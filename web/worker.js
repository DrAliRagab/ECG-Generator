import { simulateMessage } from '../src/runtime/simulation.js';

// Module worker in development; the offline bundle executes this same entry
// in its worker scope and stops before loading the user interface.
if (typeof document === 'undefined') {
  self.onmessage = ({ data }) => simulateMessage(data, (result,buffers)=>self.postMessage(result,buffers));
}
