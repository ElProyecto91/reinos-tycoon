/** Compresión de repeticiones: ocupan unas cinco veces menos en el dispositivo y en el servidor. */
const MARK = 'gz:';

async function through(data: Uint8Array<ArrayBuffer>, stream: GenericTransformStream): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(stream as ReadableWritablePair<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>)).arrayBuffer());
}

/** Si el navegador no sabe comprimir, devuelve el texto tal cual. */
export async function pack(text: string): Promise<string> {
  if (typeof CompressionStream === 'undefined' || !text) return text;
  try {
    const bytes = await through(new TextEncoder().encode(text), new CompressionStream('gzip'));
    let raw = '';
    for (let i = 0; i < bytes.length; i += 8192) raw += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return MARK + btoa(raw);
  } catch {
    return text;
  }
}

export async function unpack(data: string): Promise<string> {
  if (!data.startsWith(MARK)) return data;
  const raw = atob(data.slice(MARK.length));
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return new TextDecoder().decode(await through(bytes, new DecompressionStream('gzip')));
}
