import { readFileSync } from 'node:fs';
import Ajv from 'ajv';
import addFormats from 'ajv-formats';

const ajv = new Ajv({ strict: true, allowUnionTypes: true, ownProperties: true });
addFormats(ajv, ['date-time']);
for (const name of ['deck', 'slide-map', 'approval', 'report']) {
  const url = new URL(name + '.schema.json', import.meta.url);
  ajv.addSchema(JSON.parse(readFileSync(url, 'utf8')));
}

function validator(name, checkLinks) {
  const validate = ajv.getSchema(name + '.schema.json');
  return value => {
    if (!validate(value)) {
      const errors = validate.errors;
      const message = ajv.errorsText(errors, { dataVar: name });
      throw new TypeError(message, { cause: errors });
    }
    checkLinks?.(value);
    return value;
  };
}

function unique(items, path, field = 'id') {
  const seen = new Set();
  for (const item of items) {
    const key = typeof item === 'string' ? item : item[field];
    if (seen.has(key)) throw new TypeError(path + ': 중복 ' + field + ' ' + key);
    seen.add(key);
  }
  return seen;
}

function checkSpec(spec) {
  unique(spec.slides, 'slides');
  const assets = unique(spec.assets, 'assets');
  const references = unique(spec.references ?? [], 'references');
  for (const slide of spec.slides) {
    unique(slide.blocks, slide.id + '/blocks');
    const checkReference = id => {
      if (!references.has(id)) throw new TypeError(slide.id + ': 알 수 없는 referenceId ' + id);
    };
    for (const id of slide.references ?? []) {
      // The weekly adapter embeds complete paper objects alongside reference IDs.
      if (typeof id === 'string') checkReference(id);
    }
    for (const block of slide.blocks) {
      if (block.type === 'figure' && !assets.has(block.assetId)) {
        throw new TypeError(slide.id + '/' + block.id + ': 알 수 없는 assetId ' + block.assetId);
      }
      if (block.type === 'citation') checkReference(block.referenceId);
    }
  }
}

export const validateSpec = validator('deck', checkSpec);
export const validateMap = validator('slide-map', map => unique(map.slides, 'slides', 'slideId'));
export const validateReport = validator('report');
export const validateApproval = validator('approval', record => {
  checkSpec(record.spec);
  if (record.deckId !== record.spec.deckId) throw new TypeError('approval: deckId 불일치');
});
