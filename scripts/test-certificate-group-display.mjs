import assert from 'node:assert/strict';
import test from 'node:test';
import {certificateNames, certificateGroupName, weeklyCertificateTitle} from '../src/lib/community/certificate-group-display.ts';
test('group titles are always Mumins while individual titles remain gender-specific',()=>{
 for(const kind of ['girl','boy','neutral',null]) for(const count of [2,3,20]) assert.equal(weeklyCertificateTitle(kind,count),'Mumins of the Week');
 assert.equal(weeklyCertificateTitle('girl',1),'Mumina of the Week');
 assert.equal(weeklyCertificateTitle('boy',1),'Mumin of the Week');
});
test('existing combined names are compact and alphabetical; a missing legacy name cannot omit recipients',()=>{
 assert.deepEqual(certificateNames('Child Z & child A & Child M',['one','two','three']),['child A','Child M','Child Z']);
 assert.deepEqual(certificateNames('Old collective label',['Child B','Child A']),['Child A','Child B']);
 assert.deepEqual(certificateNames(null,['Child B','Child A']),['Child A','Child B']);
 assert.deepEqual(certificateNames('Same & Same',['one','two']),['Same','Same']);
});
test('collective names are optional, whitespace-normalised and bounded',()=>{
 assert.equal(certificateGroupName('  Badr   Class  '),'Badr Class');
 assert.equal(certificateGroupName('  '),null);
 assert.throws(()=>certificateGroupName('x'.repeat(81)),/80/);
});

test('migration updates existing shared weekly titles and preserves individual awards and credits',async()=>{
 const {DatabaseSync}=await import('node:sqlite'); const fs=await import('node:fs');
 const sql=new DatabaseSync(':memory:');
 try{
  sql.exec("CREATE TABLE RecognitionAward(id TEXT,badgeKey TEXT,secondStudentId TEXT,title TEXT,pointsBonus INTEGER); CREATE TABLE RecognitionAwardRecipient(awardId TEXT);");
  const insert=sql.prepare('INSERT INTO RecognitionAward VALUES(?,?,?,?,150)');
  insert.run('single','MUMIN_OF_WEEK',null,'Mumina of the Week');
  insert.run('pair','MUMIN_OF_WEEK','second','Muminas of the Week');
  insert.run('group','MUMIN_OF_WEEK',null,'Mumina of the Week');
  insert.run('other','HELPER','second','The Helper');
  sql.exec("INSERT INTO RecognitionAwardRecipient VALUES('group')");
  sql.exec(fs.readFileSync('prisma/migrations/20261207010000_weekly_certificate_group_labels/migration.sql','utf8'));
  const rows=sql.prepare('SELECT * FROM RecognitionAward ORDER BY id').all();
  assert.equal(rows.find(row=>row.id==='single').title,'Mumina of the Week');
  assert.equal(rows.find(row=>row.id==='pair').title,'Mumins of the Week');
  assert.equal(rows.find(row=>row.id==='group').title,'Mumins of the Week');
  assert.equal(rows.find(row=>row.id==='other').title,'The Helper');
  assert.ok(rows.every(row=>row.pointsBonus===150&&row.groupName===null));
 }finally{sql.close();}
});
