// Internal identity marker. No database or package dependencies in the standalone runtime.
const adapters=new WeakSet();
export const isLocalMemberAuth=value=>adapters.has(value);
export const brandLocalMemberAuth=value=>{adapters.add(value);return value;};
