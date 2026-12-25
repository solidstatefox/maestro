/** Shared metric operand resolution: Kind membership precedes guarded conversion. */
import type {SankeyTerm} from "../sankey-coverage";
import type {KindMembership,MaestroKindSnapshot,MaestroKind} from "../maestro-kinds";
import {isCoercibleNumericLexical} from "../virtuoso-numeric-coercion";
import {MUI} from "./catalog";
export type OperandInterpretation=Readonly<{kind:MaestroKind;membership:KindMembership;value:number|string}>;
export type ResolvedOperand=Readonly<{value:unknown;interpretation?:OperandInterpretation}>;
const interpreted=(value:number|string,kind:MaestroKind,membership:KindMembership):ResolvedOperand=>Object.freeze({value,interpretation:Object.freeze({kind,membership,value})});
export class IncompatibleTensorOperand extends Error {}
const fail=(message:string):never=>{throw new IncompatibleTensorOperand(message);};
const XSD = "http://www.w3.org/2001/XMLSchema#";
const integerKinds = new Set(["integer", "int", "long", "short", "byte", "nonNegativeInteger", "positiveInteger", "nonPositiveInteger", "negativeInteger", "unsignedLong", "unsignedInt", "unsignedShort", "unsignedByte"]);
const integerBounds: Readonly<Record<string, readonly [number, number]>> = {
  int: [-2147483648, 2147483647], short: [-32768, 32767], byte: [-128, 127],
  unsignedInt: [0, 4294967295], unsignedShort: [0, 65535], unsignedByte: [0, 255],
  nonNegativeInteger: [0, Number.MAX_SAFE_INTEGER], positiveInteger: [1, Number.MAX_SAFE_INTEGER],
  nonPositiveInteger: [Number.MIN_SAFE_INTEGER, 0], negativeInteger: [Number.MIN_SAFE_INTEGER, -1], unsignedLong: [0, Number.MAX_SAFE_INTEGER],
};
function numeric(t: SankeyTerm, kinds: MaestroKindSnapshot): ResolvedOperand {
  if (t.type !== "literal" || t.datatype === XSD+"boolean") return fail("numeric comparison requires a numeric literal");
  const membership = kinds.membership("numeric",t.value,t.type,t.datatype);
  if (!membership) return fail("numeric datatype or discovered Numeric Kind required");
  const s = t.value.trim();
  if (membership === "extensional") {
    if (!isCoercibleNumericLexical(s)) return fail("extensional Numeric Kind is outside the finite lexical domain");
    return interpreted(Number(s),"numeric",membership);
  }
  if (t.lang) return fail("invalid language on typed numeric literal");
  const kind = t.datatype!.slice(XSD.length), int = integerKinds.has(kind);
  const pattern = int ? /^[+-]?\d+$/ : kind === "decimal" ? /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/ : /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
  if (!pattern.test(s)) return fail("invalid numeric lexical form");
  const v = kind === "float" ? Math.fround(Number(s)) : Number(s);
  const bounds = integerBounds[kind];
  if (!Number.isFinite(v) || int && !Number.isSafeInteger(v) || bounds && (v < bounds[0] || v > bounds[1])) return fail("numeric value outside supported finite domain");
  return interpreted(v,"numeric",membership);
}
export function resolveTensorOperand(t: Readonly<SankeyTerm>, input: string, kinds: MaestroKindSnapshot, decodeStructuredOperand?: (term: Readonly<SankeyTerm>, inputKind: string) => unknown): ResolvedOperand {
  switch (input) {
    case MUI + "TensorRDFTermPair":
      if (t.type === "uri") return { value: { termType: "NamedNode", value: t.value } };
      if (t.type === "bnode" && t.scope) return { value: { termType: "BlankNode", value: t.value, scope: t.scope } };
      if (t.type === "literal") return { value: { termType: "Literal", value: t.value, datatype: t.datatype, language: t.lang ?? "" } };
      throw new Error("invalid RDF term operand");
    case MUI + "TensorNumberPair": return numeric(t,kinds);
    case MUI + "TensorStringPair": {
      if(t.type!=="literal")return fail("text comparison requires a literal");
      if([XSD+"string","http://www.w3.org/1999/02/22-rdf-syntax-ns#langString"].includes(t.datatype??XSD+"string")) return {value:t.value};
      // Do not reinterpret an intrinsically numeric/temporal datatype as text.
      if(t.datatype?.startsWith(XSD)||kinds.membership("numeric",t.value,t.type,t.datatype)==="intensional"||kinds.membership("date",t.value,t.type,t.datatype)==="intensional")return fail("text comparison requires a string or discovered lexical text Kind");
      const kind=(["text","email","phone","web-url"] as const).find(k=>kinds.membership(k,t.value,"literal",t.datatype)==="extensional");
      if(!kind)return fail("text comparison requires a string or discovered lexical text Kind");
      return interpreted(t.value,kind,"extensional");
    }
    case MUI + "TensorDateTimePair": {
      if (t.type !== "literal") return fail("temporal comparison requires a dateTime literal");
      const typed = [XSD+"dateTime",XSD+"dateTimeStamp"].includes(t.datatype??"");
      const membership = kinds.membership("date",t.value,t.type,t.datatype);
      if (!typed && membership !== "extensional") return fail("timezone-qualified dateTime or discovered Date Kind required");
      const s=t.value.trim();
      // Date Kind is broader than the dateTime metric. Never invent midnight or a timezone.
      const parts=/^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d):(\d\d)(?:\.\d+)?(?:Z|([+-])(\d\d):(\d\d))$/.exec(s);
      if(!parts || !Number.isFinite(Date.parse(s))) return fail("expected timezone-qualified dateTime");
      const [,y,m,day,h,min,sec,,oh,om]=parts;
      const year=Number(y),month=Number(m),d=Number(day),leap=year%4===0&&(year%100!==0||year%400===0);
      if(month<1||month>12||d<1||d>[31,leap?29:28,31,30,31,30,31,31,30,31,30,31][month-1]||Number(h)>23||Number(min)>59||Number(sec)>59||Number(oh??0)>14||Number(om??0)>59||(Number(oh)===14&&Number(om)!==0)) return fail("invalid dateTime calendar or offset");
      return interpreted(s,"date",typed?"intensional":"extensional");
    }
    case MUI + "TensorPredicatePair": case MUI + "TensorResourcePair":
      if (t.type !== "uri") return fail("resource comparison requires named IRIs");
      return {value:t.value};
    case MUI + "TensorSetPair": case MUI + "TensorVectorPair": case MUI + "TensorGeoPointPair":
      if (!decodeStructuredOperand) throw new Error(`no trusted operand codec for ${input}`);
      return {value:decodeStructuredOperand(Object.freeze({...t}),input)};
    default: throw new Error(`unsupported operand contract ${input}`);
  }
}
