import * as tailor from './tailor_v4.js';
import * as enhance from './enhance_v5.js';
export const promptFor = req => req.options?.mode === 'enhance' ? enhance : tailor;
