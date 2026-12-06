import assert from 'node:assert/strict';
import test from 'node:test';
import {certificateRecipients, certificateGroupSuffix} from '../src/lib/community/weekly-certificate-recipients.ts';
const students=[{id:'a',name:'Child One'},{id:'b',name:'Child Two'},{id:'c',name:'Child Three'}];
test('single, pair and group names are editable and retain canonical retry identity',()=>{
 assert.equal(certificateRecipients(['a'],['Edited Name'],students).displayName,'Edited Name');
 const a=certificateRecipients(['c','a','b'],['Third','First','Second'],students);
 assert.deepEqual(a.recipients.map(child=>child.id),['a','b','c']);
 assert.equal(a.displayName,'First & Second & Third');
 assert.equal(certificateGroupSuffix(['a']),'');
 assert.equal(certificateGroupSuffix(['b','a']),':pair:a:b');
 assert.equal(certificateGroupSuffix(['c','a','b']),certificateGroupSuffix(['b','c','a']));
 assert.ok(certificateGroupSuffix(['a','b','c']).length < 80);
});
test('server rejects duplicates, ineligible IDs, blank children and oversized printed names',()=>{
 assert.throws(()=>certificateRecipients(['a','a'],[],students),/once/);
 assert.throws(()=>certificateRecipients(['unknown'],[],students),/eligible/);
 assert.throws(()=>certificateRecipients([''],[],students),/Choose/);
 assert.throws(()=>certificateRecipients([],[],students),/Choose/);
 assert.throws(()=>certificateRecipients(['a'],['x'.repeat(81)],students),/80/);
 assert.throws(()=>certificateRecipients(['a','b','c'],Array(3).fill('x'.repeat(70)),students),/170/);
 assert.throws(()=>certificateRecipients(Array(21).fill('a'),[],students),/20/);
 assert.equal(certificateRecipients(['a'],['   '],students).displayName,'Child One');
});
