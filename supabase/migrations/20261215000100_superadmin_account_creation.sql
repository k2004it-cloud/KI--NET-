alter table public.admin_audit_log
  drop constraint if exists admin_audit_log_action_check;

alter table public.admin_audit_log
  add constraint admin_audit_log_action_check
  check (action in ('admin_created', 'superadmin_created', 'admin_password_reset', 'admin_password_changed'));
