export const MAX_FRAMES = 10_000;
export const MAX_TSL_BYTES = 256 * 1024 * 1024;
export const FRAME_LIMIT = 'TSLの上限は10,000フレームです';
export const BYTE_LIMIT = 'TSLの容量上限は256 MiB（268,435,456バイト）です';
export function checkTslBytes(size){
 if(size>MAX_TSL_BYTES)throw Error(BYTE_LIMIT);
}
