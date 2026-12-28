import { renderShot } from './still.js';
import { ensureShiftAtlas } from './engine/tsl-shift-grid.js';
// Shared by both fixed-size modes. Do not capture or select a mode here.
ensureShiftAtlas(20).catch(()=>{});
self.onmessage = async ({data}) => {
  try {
    const canvas=await renderShot(data);
    self.postMessage({stage:'encoding'});
    const blob=await canvas.convertToBlob({type:'image/png'});
    canvas.width=canvas.height=1;
    self.postMessage({blob});
  } catch(error) {self.postMessage({error:error.message});}
};
