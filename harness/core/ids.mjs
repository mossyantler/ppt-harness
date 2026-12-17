export const validId=id=>typeof id==='string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id) && !/^(con|prn|aux|nul|com\d|lpt\d)$/.test(id);
export const weeklyId=id=>/^weekly-\d{4}-w(?:0[1-9]|[1-4]\d|5[0-3])$/.test(id);
export function assertId(id){if(!validId(id))throw Error('INVALID_DECK_ID '+id)}
