// Shared invariant for actual stock movement minus outstanding reservations.
import {BusinessError} from './business-api.mjs';
const fail=(code,message)=>{throw new BusinessError(code,message);};
export const retailStockCounts=r=>{const on_hand=Number(r.on_hand),reserved=Number(r.reserved);if(!Number.isSafeInteger(on_hand)||!Number.isSafeInteger(reserved)||on_hand<0||reserved<0||reserved>on_hand)fail('CONFLICT','Inventory discrepancy requires review');return {on_hand,reserved,available:on_hand-reserved};};
