-- =====================================================================
--  Propostas do Gerador de Propostas Solturi no controle interno
--  (aba Vendas e instalações do Portal Elettra).
--  Cole no Supabase > SQL Editor e clique em "Run" (depois de vendas.sql).
--  Pode rodar de novo: é idempotente.
-- =====================================================================

-- Cópia das propostas da planilha do gerador (a aba sincroniza ao abrir).
-- "situacao" é controlada só aqui: aberta, fechada (virou venda) ou perdida.
create table if not exists public.vendas_propostas (
  numero          int primary key,
  tipo            text,                      -- recarga, instalacao ou analisador
  cliente         text,
  valor           numeric(14,2),
  emissao         date,
  representante   text,
  atualizado_em   timestamptz,               -- quando foi salva no gerador
  dados           jsonb not null default '{}'::jsonb,  -- proposta completa (estações, opcionais, local...)
  situacao        text not null default 'aberta' check (situacao in ('aberta','fechada','perdida')),
  fechada_em      date,
  motivo_perda    text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists vendas_propostas_emissao_idx on public.vendas_propostas (emissao);

-- Cada venda pode vir de uma proposta (uma proposta com várias estações gera várias vendas)
alter table public.vendas add column if not exists proposta_numero int
  references public.vendas_propostas(numero) on delete set null;
create index if not exists vendas_proposta_idx on public.vendas (proposta_numero);

drop trigger if exists vendas_propostas_updated on public.vendas_propostas;
create trigger vendas_propostas_updated before update on public.vendas_propostas
  for each row execute function public.vendas_tocar_updated_at();

alter table public.vendas_propostas enable row level security;
drop policy if exists "logado_tudo_vendas_propostas" on public.vendas_propostas;
create policy "logado_tudo_vendas_propostas" on public.vendas_propostas
  for all to authenticated using (true) with check (true);
revoke all on public.vendas_propostas from anon;
