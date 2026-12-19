-- When Rig last looked for a part's manual on its maker's download hosts by the
-- maker's file names (MSI, Gigabyte and ASRock boards), null when it never has.
-- A miss cached before that look existed doesn't stop the look.
alter table manual_sources add column probed_at timestamptz;
