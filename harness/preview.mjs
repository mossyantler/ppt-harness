import {main} from './cli.mjs';
await main(['preview',...process.argv.slice(2)]);
