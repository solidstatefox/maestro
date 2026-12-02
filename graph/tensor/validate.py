"""Seed integrity checks; requires rdflib. Not a general SHACL engine."""
import json, re
from pathlib import Path
from collections import Counter
from rdflib import Graph, Namespace, RDF, RDFS, XSD, Literal, URIRef
from rdflib.namespace import SH
from rdflib.collection import Collection

P = Path(__file__).resolve().parent
M = Namespace('gttp://ggg.maestro.ecosys/ns/ui#')
manifest = {k:v for k,v in json.loads((P.parent/'manifest.json').read_text()).items() if v=='tensor'}
expected = {f.relative_to(P.parent).as_posix() for f in P.rglob('*.ttl') if 'examples' not in f.relative_to(P).parts and f.name != 'provider.ttl'}
assert set(manifest) == expected and set(manifest.values()) == {'tensor'}
assert json.loads((P.parent/'graph-registry.json').read_text())['tensor']=='{base}/tensor'
g = Graph()
for f in manifest:
    g.parse(P.parent/f, format='turtle')
classes = [M.DistanceFunction,M.SimilarityFunction,M.NormalizationFunction,M.AggregationFunction,M.SpecificationFunction,M.EmbeddingFunction]

def one(g,s,p):
    vs = list(g.objects(s,p)); assert len(vs)==1,(s,p,vs); return vs[0]

def check(g, n):
    funcs = {s:c for c in classes for s in g.subjects(RDF.type,c)}
    assert len(funcs)==n
    for s,c in funcs.items():
        assert isinstance(s,URIRef) and len(set(g.objects(s,RDF.type)) & set(classes))==1
        assert list(g.objects(s,RDFS.label))
        for k,cls in [(M.tensorFamily,M.TensorFunctionFamily),(M.tensorInputKind,M.TensorInputKind),(M.tensorOutputKind,M.TensorOutputKind)]:
            assert (one(g,s,k),RDF.type,cls) in g
        for p in [M.tensorFormula,M.tensorDomain]: assert isinstance(one(g,s,p),Literal)
        assert re.fullmatch(r'\d+\.\d+\.\d+',str(one(g,s,M.tensorVersion)))
        impl=one(g,s,M.tensorImplementation)
        assert (impl,RDF.type,M.TensorFunctionImplementation) in g
        assert re.fullmatch(r'[A-Za-z][A-Za-z0-9_.-]*',str(one(g,impl,M.tensorEntryPoint)))
        assert re.fullmatch(r'\d+\.\d+\.\d+',str(one(g,impl,M.tensorVersion)))
        assert (one(g,impl,M.tensorBackend),RDF.type,M.TensorBackend) in g
        assert one(g,impl,M.tensorImplementationStatus) in (M.TensorProposed,M.TensorDeferred)
        norms=list(g.objects(s,M.tensorDefaultNormalization)); assert len(norms)<=1
        if norms:
            assert (norms[0],RDF.type,M.NormalizationFunction) in g
            assert (norms[0],M.tensorAcceptsOutput,one(g,s,M.tensorOutputKind)) in g
        if c==M.NormalizationFunction:
            assert one(g,s,M.tensorOutputKind)==M.TensorUnitCloseness
            assert list(g.objects(s,M.tensorAcceptsOutput))
        names=set(); orders=set()
        for p in g.objects(s,M.tensorParameter):
            name=str(one(g,p,M.tensorParameterName)); assert name not in names and re.fullmatch(r'[A-Za-z][A-Za-z0-9_]*',name); names.add(name)
            assert (p,RDF.type,M.TensorParameter) in g
            order=int(one(g,p,SH.order)); assert order>0 and order not in orders; orders.add(order)
            assert int(one(g,p,SH.minCount))==int(one(g,p,SH.maxCount))==1
            dts=list(g.objects(p,SH.datatype)); kinds=list(g.objects(p,SH.nodeKind))
            assert (len(dts)==1 and not kinds) or (not dts and kinds==[SH.IRI])
            dt=dts[0] if dts else None
            if dt is not None: assert isinstance(dt,URIRef)
            choices=list(g.objects(p,SH['in'])); assert len(choices)<=1
            allowed=list(Collection(g,choices[0])) if choices else None
            if allowed is not None: assert allowed and len(set(allowed))==len(allowed)
            defaults=list(g.objects(p,SH.defaultValue)); assert len(defaults)<=1
            if defaults:
                val=defaults[0]
                if dt is not None: assert isinstance(val,Literal) and val.datatype==dt and val.ill_typed is not True
                else: assert isinstance(val,URIRef)
                if allowed is not None: assert val in allowed
                for pred,compare in [(SH.minInclusive,lambda a,b:a>=b),(SH.minExclusive,lambda a,b:a>b),(SH.maxInclusive,lambda a,b:a<=b),(SH.maxExclusive,lambda a,b:a<b)]:
                    for limit in g.objects(p,pred): assert compare(val.toPython(),limit.toPython()),(s,p,val,limit)
    rows=list(g.query((P/'discover.rq').read_text())); assert len(rows)==n and len({r.function for r in rows})==n
    return funcs
funcs=check(g,55)
assert len({one(g,one(g,f,M.tensorImplementation),M.tensorEntryPoint) for f in funcs})==55
for cls,default in [(M.AggregationFunction,M.WeightedRadialRMS),(M.SpecificationFunction,M.ExponentialSpecification),(M.TensorMissingPolicy,M.MissingZero)]:
    assert {s for s in g.subjects(RDF.type,cls) if (s,M.tensorDefault,Literal(True)) in g}=={default}
assert len(set(g.subjects(RDF.type,M.TensorMissingPolicy)))==4
for pred in [M.CorrespondenceFunction,M.InterpolationFunction]: assert not list(g.subjects(RDF.type,pred))
print(f'PASS: {len(manifest)} manifest seed TTL files; {len(g)} unique RDF triples in seed union')
print('PASS: 55 unique function declarations and kernel keys, versioned references and compatible default normalizations')
print('PASS: parameter names/orders/types/defaults/bounds, default aggregation/specification/missing policy, four missing policies')
print('PASS: discovery SPARQL returns exactly 55 distinct declarations')
print('Catalog counts:',dict(Counter(str(c).split('#')[-1] for c in funcs.values())))
g.parse(P/'examples/enrollment-profile.ttl',format='turtle'); check(g,57)
print('PASS: optional RDF-only example extends discovery to 57 functions, reusing existing implementation keys')
sem=M.SemanticTextDistance; emb=M.VirtuosoTextEmbedding
assert one(g,sem,M.tensorEmbeddingFunction)==emb
assert one(g,sem,M.tensorEmbeddingVersion)==one(g,emb,M.tensorVersion)
assert one(g,emb,M.tensorInputKind)==M.TensorString and one(g,emb,M.tensorOutputKind)==M.TensorEmbeddingVector
assert one(g,sem,M.tensorInputKind)==M.TensorStringPair
assert (M.SemanticTextModelParameter,M.tensorChoiceSource,M.TensorAuthorizedVirtuosoModels) in g
assert not list(g.objects(M.SemanticTextModelParameter,SH.defaultValue))
assert (emb,M.tensorParameter,M.SemanticTextModelParameter) in g and (sem,M.tensorParameter,M.SemanticTextModelParameter) in g
choices=list(Collection(g,one(g,M.SemanticTextVectorMetricParameter,SH['in'])))
assert choices==[M.CosineDistance,M.ManhattanDistance,M.EuclideanDistance]
for f in choices:
    assert (f,RDF.type,M.DistanceFunction) in g and one(g,f,M.tensorInputKind)==M.TensorVectorPair and one(g,f,M.tensorOutputKind)==M.TensorNonNegativeDistance
for f in (sem,emb): assert one(g,one(g,f,M.tensorImplementation),M.tensorImplementationStatus)==M.TensorDeferred
print('PASS: composite embedding dependency, shared model parameter, IRI choices and existing vector metric contracts; both adapters deferred')
print('This Python check covers RDF integrity only; runtime checks are reported separately.')
