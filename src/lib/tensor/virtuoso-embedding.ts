import type { ExecutionAdapters } from "./registry";
import { vector } from "./value-domain";
export type AuthorizedEmbeddingModel = {
    name: string;
    revision: string;
    dimensions: number;
};
/** Native transport is supplied by the approved consumer. No RDF-supplied SQL,
 * arbitrary endpoint, API key, or model can enter the execution path. The
 * actual Virtuoso SPARQL wrapper must be established on the selected endpoint. */
export interface VirtuosoEmbeddingTransport {
    listAuthorizedModels(signal?: AbortSignal): Promise<readonly AuthorizedEmbeddingModel[]>;
    embedBatch(texts: readonly string[], model: AuthorizedEmbeddingModel, signal?: AbortSignal): Promise<readonly (readonly number[])[]>;
}
export async function verifyVirtuosoEmbeddingTransport(transport: VirtuosoEmbeddingTransport, signal?: AbortSignal): Promise<NonNullable<ExecutionAdapters["embedding"]>> {
    const models = new Map<string, AuthorizedEmbeddingModel>();
    for (const model of await transport.listAuthorizedModels(signal)) {
        signal?.throwIfAborted();
        if (!model.name || !model.revision || !Number.isSafeInteger(model.dimensions) || model.dimensions < 1 || model.dimensions > 65536 || models.has(model.name))
            throw new Error("Invalid authorized embedding model metadata");
        const result = await transport.embedBatch(["Maestro capability witness", "Maestro capability witness two"], model, signal);
        signal?.throwIfAborted();
        if (result.length !== 2 || result.some(v => vector(v).length !== model.dimensions))
            throw new Error("Embedding capability witness failed");
        models.set(model.name, Object.freeze({ ...model }));
    }
    return { models, embed: async (texts, name, revision, requestSignal) => {
            const model = models.get(name);
            if (!model || model.revision !== revision)
                throw new Error("Unverified embedding model revision");
            requestSignal?.throwIfAborted();
            const result = await transport.embedBatch(texts, model, requestSignal);
            requestSignal?.throwIfAborted();
            if (result.length !== texts.length || result.some(v => vector(v).length !== model.dimensions))
                throw new Error("Incomplete or incompatible embedding response");
            return result;
        } };
}
