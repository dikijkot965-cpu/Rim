select cron.schedule(
  'rim-rin-shared-context-retention',
  '15 * * * *',
  $job$delete from public.rim_rin_shared_context where captured_at < now() - interval '30 days'$job$
);
