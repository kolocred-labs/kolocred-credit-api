CREATE INDEX entries_member_ledger_event_idx ON entries (member, ledger DESC, event_index DESC);
CREATE INDEX finishes_member_ledger_event_idx ON finishes (member, ledger DESC, event_index DESC);
