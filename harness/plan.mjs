import {main} from './cli.mjs';
await main(['plan',...process.argv.slice(2)]);
