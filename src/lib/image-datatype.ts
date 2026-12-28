export const MAESTRO_IMAGE_DATATYPE_IRI = "urn:maestro:datatype:image";

const IMAGE_FILE_EXTENSION = /\.(?:apng|avif|bmp|gif|jpe?g|png|svg|tiff?|webp)(?:[?#].*)?$/i;
const IMAGE_DATA_URL = /^data:image\/[a-z0-9.+-]+(?:;[^,]*)?,/i;

export function isImageUrl(value: string): boolean {
  const candidate = value.trim();
  if (!candidate) return false;
  if (IMAGE_DATA_URL.test(candidate)) return true;
  return /^[a-z][a-z0-9+.-]*:/i.test(candidate) && IMAGE_FILE_EXTENSION.test(candidate);
}

export function isImageDatatypeEvidence(value: string): boolean {
  return value === MAESTRO_IMAGE_DATATYPE_IRI || /^image\//i.test(value);
}
