-- =====================================================================
--  Agente de Projetos (WhatsApp + HUD) — schema do banco (Supabase)
--  Cole este arquivo inteiro no Supabase > SQL Editor e clique em "Run".
--  Pode rodar de novo sem problema: ele é idempotente.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- Projetos
-- ---------------------------------------------------------------------
create table if not exists public.projetos (
  id            uuid primary key default gen_random_uuid(),
  nome          text not null unique,
  cliente       text,
  descricao     text,
  status        text not null default 'em_andamento'
                check (status in ('planejamento','em_andamento','pausado','concluido','cancelado')),
  data_inicio   date,
  data_previsao date,
  orcamento     numeric(14,2),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Registros de cada projeto (compras, tarefas, entregas, notas...)
-- ---------------------------------------------------------------------
create table if not exists public.registros (
  id            uuid primary key default gen_random_uuid(),
  projeto_id    uuid not null references public.projetos(id) on delete cascade,
  tipo          text not null default 'nota'
                check (tipo in ('compra','servico','despesa','entrega','tarefa','lembrete','marco',
                                'reuniao','problema','documento','contato','nota')),
  titulo        text not null,
  descricao     text,
  valor         numeric(14,2),
  fornecedor    text,
  data_evento   date default current_date,   -- quando aconteceu (data da compra, da reunião...)
  data_prevista date,                         -- prazo / previsão de entrega
  status        text not null default 'pendente'
                check (status in ('pendente','em_andamento','concluido','atrasado','cancelado')),
  etiqueta      text check (etiqueta in ('urgente','importante','aguardando')),  -- prioridade (vazio = normal)
  observacao    text,                                                             -- anotação livre
  dados        jsonb not null default '{}'::jsonb,  -- campos extras livres (qtd, NF, contato...)
  origem        text not null default 'hud' check (origem in ('whatsapp','hud')),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

-- Atualiza bancos criados antes dos lembretes e etiquetas (dez/2026)
alter table public.registros add column if not exists etiqueta text;
alter table public.registros add column if not exists observacao text;
alter table public.registros drop constraint if exists registros_tipo_check;
alter table public.registros add constraint registros_tipo_check
  check (tipo in ('compra','servico','despesa','entrega','tarefa','lembrete','marco',
                  'reuniao','problema','documento','contato','nota'));
alter table public.registros drop constraint if exists registros_etiqueta_check;
alter table public.registros add constraint registros_etiqueta_check
  check (etiqueta in ('urgente','importante','aguardando'));

-- Cronograma: etapas (início e término), agendamentos (hora) e data real de conclusão
alter table public.registros add column if not exists data_inicio    date;
alter table public.registros add column if not exists hora           time;
alter table public.registros add column if not exists data_conclusao date;
alter table public.registros drop constraint if exists registros_tipo_check;
alter table public.registros add constraint registros_tipo_check
  check (tipo in ('compra','servico','despesa','entrega','tarefa','lembrete','marco',
                  'reuniao','problema','documento','contato','nota','etapa','agendamento'));
create index if not exists registros_inicio_idx on public.registros(data_inicio);

-- Anexos (fotos, PDFs, documentos): [{caminho, nome, tipo, tamanho}]; os arquivos ficam no Storage, pasta "anexos"
alter table public.registros add column if not exists anexos jsonb not null default '[]'::jsonb;

create index if not exists registros_projeto_idx on public.registros(projeto_id);
create index if not exists registros_prevista_idx on public.registros(data_prevista);

-- ---------------------------------------------------------------------
-- Processos: em que etapa o projeto está (lista editável pela HUD e
-- pelo WhatsApp). Cada projeto aponta para o seu processo atual.
-- ---------------------------------------------------------------------
create table if not exists public.processos (
  id          uuid primary key default gen_random_uuid(),
  nome        text not null unique,
  ordem       integer not null default 1000,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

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

alter table public.projetos add column if not exists processo_id uuid
  references public.processos(id) on delete set null;
alter table public.projetos add column if not exists processo_desde timestamptz;  -- desde quando está no processo

-- ---------------------------------------------------------------------
-- Histórico da conversa no WhatsApp (memória curta do agente)
-- ---------------------------------------------------------------------
create table if not exists public.mensagens (
  id          bigint generated always as identity primary key,
  telefone    text not null,
  papel       text not null check (papel in ('user','assistant')),
  conteudo    text not null,
  created_at  timestamptz not null default now()
);
create index if not exists mensagens_tel_idx on public.mensagens(telefone, created_at desc);

-- IDs de mensagens do WhatsApp já processadas (evita responder duas vezes)
create table if not exists public.wa_processadas (
  wamid       text primary key,
  created_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- updated_at automático
-- ---------------------------------------------------------------------
create or replace function public.tocar_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists projetos_updated on public.projetos;
create trigger projetos_updated before update on public.projetos
  for each row execute function public.tocar_updated_at();

drop trigger if exists registros_updated on public.registros;
create trigger registros_updated before update on public.registros
  for each row execute function public.tocar_updated_at();

drop trigger if exists processos_updated on public.processos;
create trigger processos_updated before update on public.processos
  for each row execute function public.tocar_updated_at();

-- data de conclusão automática (dia de Brasília em que virou "concluído"; limpa se reabrir)
create or replace function public.marcar_conclusao() returns trigger
language plpgsql as $$
begin
  if new.status = 'concluido' then
    if tg_op = 'INSERT' or old.status is distinct from 'concluido' then
      new.data_conclusao := coalesce(new.data_conclusao, (now() at time zone 'America/Sao_Paulo')::date);
    end if;
  else
    new.data_conclusao := null;
  end if;
  return new;
end $$;

drop trigger if exists registros_conclusao on public.registros;
create trigger registros_conclusao before insert or update on public.registros
  for each row execute function public.marcar_conclusao();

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

-- ---------------------------------------------------------------------
-- Visão resumida usada nos cards da HUD
-- ---------------------------------------------------------------------
drop view if exists public.projetos_resumo;  -- recriada (p.* ganhou colunas)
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

-- ---------------------------------------------------------------------
-- Segurança (RLS): só usuários logados na HUD leem/alteram.
-- A Edge Function do WhatsApp usa a service_role e ignora o RLS.
-- ---------------------------------------------------------------------
alter table public.projetos       enable row level security;
alter table public.registros      enable row level security;
alter table public.mensagens      enable row level security;
alter table public.wa_processadas enable row level security;
alter table public.processos      enable row level security;

drop policy if exists "logado_tudo_processos" on public.processos;
create policy "logado_tudo_processos" on public.processos
  for all to authenticated using (true) with check (true);

drop policy if exists "logado_tudo_projetos" on public.projetos;
create policy "logado_tudo_projetos" on public.projetos
  for all to authenticated using (true) with check (true);

drop policy if exists "logado_tudo_registros" on public.registros;
create policy "logado_tudo_registros" on public.registros
  for all to authenticated using (true) with check (true);

drop policy if exists "logado_le_mensagens" on public.mensagens;
create policy "logado_le_mensagens" on public.mensagens
  for select to authenticated using (true);

-- Arquivos anexados: pasta privada no Storage, só para quem está logado
insert into storage.buckets (id, name, public, file_size_limit)
values ('anexos', 'anexos', false, 52428800)
on conflict (id) do nothing;

drop policy if exists "anexos_logado_ler" on storage.objects;
create policy "anexos_logado_ler" on storage.objects
  for select to authenticated using (bucket_id = 'anexos');
drop policy if exists "anexos_logado_enviar" on storage.objects;
create policy "anexos_logado_enviar" on storage.objects
  for insert to authenticated with check (bucket_id = 'anexos');
drop policy if exists "anexos_logado_apagar" on storage.objects;
create policy "anexos_logado_apagar" on storage.objects
  for delete to authenticated using (bucket_id = 'anexos');

-- ---------------------------------------------------------------------
-- Tempo real: a HUD atualiza sozinha quando o agente grava algo
-- ---------------------------------------------------------------------
do $$
begin
  begin
    alter publication supabase_realtime add table public.projetos;
  exception when duplicate_object then null;
  end;
  begin
    alter publication supabase_realtime add table public.registros;
  exception when duplicate_object then null;
  end;
  begin
    alter publication supabase_realtime add table public.processos;
  exception when duplicate_object then null;
  end;
end $$;

-- ---------------------------------------------------------------------
-- Exemplo (opcional): descomente para criar o projeto do exemplo
-- ---------------------------------------------------------------------
-- insert into public.projetos (nome, cliente, status) values ('BESS Solturi', 'Solturi', 'em_andamento')
-- on conflict (nome) do nothing;
