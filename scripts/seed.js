// Loads the sample South West Sydney portfolio. Only runs on an empty database unless you pass --force.
import fs from 'node:fs';
import vm from 'node:vm';
const { S, putMany, put } = await import('../src/db.js');
const empty = !S.contacts.length && !S.props.length;
if (!empty && !process.argv.includes('--force')) { console.log('Database already has data. Use --force to add the sample anyway.'); process.exit(0); }
vm.runInThisContext(fs.readFileSync(new URL('../public/sample.js', import.meta.url), 'utf8'));
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Sydney' }).format(new Date());
const d = globalThis.SOLE_SAMPLE(today);
for (const [col, arr] of Object.entries(d)) putMany(col, arr.map(o => ({ ...o, sample: true })));
if (!S.cfg.fee) put('cfg', { fee: 6.5, agent: '' });
console.log('Loaded sample data for', today);
