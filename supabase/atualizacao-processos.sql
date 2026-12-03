-- =====================================================================
--  Atualização: "Processo atual" dos projetos (dez/2026)
--  Lista editável de processos (compra de material inicial, aguardando
--  chegada de material...) e o processo em que cada projeto está.
--  Cole no Supabase > SQL Editor > New query e clique em "Run".
--  Pode rodar mais de uma vez sem problema. Não apaga nenhum dado.
-- =====================================================================

-- lista de processos (editável pela HUD e pelo WhatsApp)
create table if not exists public.processos (
  id          uuid primary key default gen_random_uuid(),
  nome        text not null unique,
  ordem       integer not null default 1000,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- processos iniciais (os que você já tiver com o mesmo nome ficam como estão)
insert into public.processos (nome, ordem) values
  ('Levantamento e visita técnica',            10),
  ('Projeto em elaboração',                     20),
  ('Aguardando aprovação do cliente',           30),
  ('Aguardando aprovação da concessionária',    40),
  ('Compra de material inicial',                50),
  ('Aguardando chegada de material',            60),
  ('Execução em andamento',                     70),
  ('Compra de material complementar',           80),
  ('Aguardando liberação por terceiro',         90),
  ('Testes e comissionamento',                 100),
  ('Entrega ao cliente',                       110)
on conflict (nome) do nothing;

-- processo atual do projeto e desde quando ele está nesse processo
alter table public.projetos add column if not exists processo_id uuid
  references public.processos(id) on delete set null;
alter table public.projetos add column if not exists processo_desde timestamptz;

-- "desde" muda sozinho quando o processo do projeto muda (renomear o processo não muda)
create or replace function public.marcar_processo_desde() returns trigger
language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    if new.processo_id is not null then new.processo_desde := coalesce(new.processo_desde, now()); end if;
  elsif new.processo_id is distinct from old.processo_id then
    new.processo_desde := case when new.processo_id is null then null else now() end;
  end if;
  return new;
end $$;

drop trigger if exists projetos_processo on public.projetos;
create trigger projetos_processo before insert or update on public.projetos
  for each row execute function public.marcar_processo_desde();

drop trigger if exists processos_updated on public.processos;
create trigger processos_updated before update on public.processos
  for each row execute function public.tocar_updated_at();

-- visão dos cards: agora traz o nome do processo atual
drop view if exists public.projetos_resumo;
create view public.projetos_resumo with (security_invoker = true) as
select
  p.*,
  pr.nome                           as processo,
  coalesce(a.total_registros, 0)    as total_registros,
  coalesce(a.total_gasto, 0)        as total_gasto,
  coalesce(a.total_tarefas, 0)      as total_tarefas,
  coalesce(a.tarefas_concluidas, 0) as tarefas_concluidas,
  coalesce(a.pendentes, 0)          as pendentes,
  coalesce(a.atrasados, 0)          as atrasados,
  a.ultima_atividade,
  prox.titulo                       as proximo_titulo,
  prox.data_prevista                as proxima_data
from public.projetos p
left join public.processos pr on pr.id = p.processo_id
left join lateral (
  select
    count(*)                                                                    as total_registros,
    sum(r.valor) filter (where r.tipo in ('compra','servico','despesa')
                           and r.status <> 'cancelado')                         as total_gasto,
    count(*) filter (where r.tipo = 'tarefa')                                    as total_tarefas,
    count(*) filter (where r.tipo = 'tarefa' and r.status = 'concluido')         as tarefas_concluidas,
    count(*) filter (where r.status in ('pendente','em_andamento','atrasado'))   as pendentes,
    count(*) filter (where r.status not in ('concluido','cancelado')
                       and (r.status = 'atrasado' or r.data_prevista < current_date)) as atrasados,
    max(greatest(r.created_at, r.updated_at))                                    as ultima_atividade
  from public.registros r
  where r.projeto_id = p.id
) a on true
left join lateral (
  select r.titulo, r.data_prevista
  from public.registros r
  where r.projeto_id = p.id
    and r.status not in ('concluido','cancelado')
    and r.data_prevista >= current_date
  order by r.data_prevista
  limit 1
) prox on true;

-- segurança: só usuários logados na HUD (o agente usa a service_role)
alter table public.processos enable row level security;
drop policy if exists "logado_tudo_processos" on public.processos;
create policy "logado_tudo_processos" on public.processos
  for all to authenticated using (true) with check (true);

-- tempo real: a HUD atualiza quando a lista muda
do $$
begin
  begin
    alter publication supabase_realtime add table public.processos;
  exception when duplicate_object then null;
  end;
end $$;

-- avisa a API do Supabase que as colunas mudaram
notify pgrst, 'reload schema';

-- conferência: deve listar os processos em ordem
select nome from public.processos order by ordem, nome;
