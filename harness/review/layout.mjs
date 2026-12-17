import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));

export function prepareLayout(id, activity, brief, rows, source = resolve(root, 'sources', id)) {
  const assets = Object.create(null);
  const images = brief.images ?? {};
  for (const [number, image] of Object.entries(images)) {
    const { file, mode, ratio = 65 } = image;
    const type = typeof file === 'string' && file.match(/\.(png|jpe?g|webp)$/i)?.[1];
    if (!/^[1-9]\d*$/.test(number) || +number < 2 || +number > rows.length ||
        !type || !['left', 'right', 'wide'].includes(mode) ||
        !Number.isInteger(ratio) || ratio < 35 || ratio > 80) {
      throw new Error(number + '장 그림 경로, 배치와 너비를 확인하세요.');
    }
    const path = realpathSync(resolve(source, file));
    const rel = relative(realpathSync(source), path);
    if (isAbsolute(file) || isAbsolute(rel) || rel.startsWith('..' + sep)) {
      throw new Error('그림은 해당 주차의 원본 폴더 안에 두세요.');
    }
    assets[file] = 'data:image/' + type.toLowerCase().replace(/^jpg$/, 'jpeg') +
      ';base64,' + readFileSync(path).toString('base64');
  }
  const period = [activity.period_start, activity.period_end].filter(Boolean).join(' ~ ');
  const pages = rows.map(([number, refs, message, layout, check], i) => {
    const [title, ...lines] = message.split('<br>').map(x => x.trim());
    const image = images[number];
    return {
      id: refs, short: ['표지', '요약'][i] ?? title.slice(0, 9),
      title, intro: i === 1 ? period : '', lines: lines.join('\n'),
      fig: image?.file ?? Object.keys(assets)[0] ?? '', ratio: image?.ratio ?? 65,
      mode: i === 0 ? 'cover' : image?.mode ?? 'text',
      note: layout + ' · ' + check, inc: true,
    };
  });
  return { deck: id, week: brief.week_label || id, pages, assets };
}

export function identify(layout, hash) {
  return layout.pages.map((p,i) => ({slideId: hash.slice(0,16)+'-'+(i+1), ...p}));
}

export function writeReview(layout, hash, output = resolve(root, '.artifacts', layout.deck, 'drafts')) {
  const { assets, ...data } = layout;
  const font = resolve(root, 'assets/fonts/PretendardVariable.woff2');
  const template = readFileSync(new URL('./layout.html', import.meta.url), 'utf8')
    .replace(/^@font-face.*FONTDATA.*$/m, line=>existsSync(font)?line:'');
  const values = {
    FONTDATA: existsSync(font)?readFileSync(font).toString('base64'):'',
    SEEDDATA: JSON.stringify({ ...data, pages: identify(layout, hash), i: layout.generic || layout.pages.length === 1 ? 0 : 1, version: hash, reviewHash: hash }),
    ASSETDATA: JSON.stringify(assets),
  };
  const html = template.replace(/FONTDATA|SEEDDATA|ASSETDATA/g, key => values[key].replaceAll('<', '\\u003c'));
  mkdirSync(output, { recursive: true });
  const file = resolve(output, 'layout-' + hash.slice(0, 12) + '.html');
  writeFileSync(file, html);
  return file;
}
