-- How many bytes 100,000 decisions use, in a database with the migrations of the template.
begin;
insert into agent_records (decision_id, kind, agent, model, rules_version, on_behalf_of, decided_by, action, arguments_digest, trace_id)
select decision_id, kind, 'support', 'a-model', '2026-12-26', 'customer-7',
    case when kind <> 'proposed' then 'employee-3' end, 'refund', sha256('x'), md5('x')
from (select uuidv7() as decision_id from generate_series(1, 100000)) decision,
    unnest(array['proposed', 'allowed', 'executed']) kind;
insert into agent_record_details
select decision_id, sha256('x'), '{ "customer_id": 7, "cents": 500 }', 'The package was late.', '2027-01-01'
from agent_records where kind = 'proposed';
select pg_total_relation_size('agent_records') / 100000 as records, pg_total_relation_size('agent_record_details') / 100000 as details, count(*) from agent_records;
rollback;
