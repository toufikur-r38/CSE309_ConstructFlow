-- Weight of each milestone and the percent reported by each site update.
alter table milestones add column weight numeric(6, 2);
update milestones set weight = 1;

alter table site_logs add column progress integer;

-- Convert historical quantities to cumulative whole percentages.
with running as (
  select l.id,
    floor(least(100, sum(l.quantity) over (partition by l.milestone_id order by l.date, l.sort_order) * 100 / m.quantity)) as percent
  from site_logs l
  join milestones m on m.id = l.milestone_id
  where m.quantity > 0
)
update site_logs s set progress = running.percent from running where running.id = s.id;
