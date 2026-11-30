declare module "talisman/metrics/levenshtein" { export default function levenshtein(a:readonly string[],b:readonly string[]):number; }
declare module "talisman/metrics/hamming" { export default function hamming(a:readonly string[],b:readonly string[]):number; }

declare module "talisman/metrics/jaro" { export default function jaro(a:readonly string[],b:readonly string[]):number; }
declare module "talisman/metrics/jaro-winkler" { export function custom(options:{boostThreshold:number;scalingFactor:number},a:readonly string[],b:readonly string[]):number; }
