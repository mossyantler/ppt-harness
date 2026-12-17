import {main} from './cli.mjs';
await main(['validate',...process.argv.slice(2)]);
