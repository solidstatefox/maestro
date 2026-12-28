export const MAESTRO_IMAGE_DATATYPE_IRI = "urn:maestro:datatype:image";

const IMAGE_FILE_EXTENSION = /\.(?:apng|avif|bmp|gif|jpe?g|png|svg|tiff?|webp)$/i;
const IMAGE_DATA_URL = /^data:image\/[a-z0-9.+-]+(?:;[^,]*)?,/i;

export function isImageUrl(value: string): boolean {
  const candidate = value.trim();
  if (!candidate) return false;
  if (IMAGE_DATA_URL.test(candidate)) return true;
  const path = candidate.split(/[?#]/, 1)[0];
  return /^[a-z][a-z0-9+.-]*:/i.test(path) && IMAGE_FILE_EXTENSION.test(path);
}

export function isImageDatatypeEvidence(value: string): boolean {
  return value === MAESTRO_IMAGE_DATATYPE_IRI || /^image\//i.test(value);
}
