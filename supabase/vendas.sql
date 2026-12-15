-- =====================================================================
--  Vendas e instalações de estações de recarga (aba do Portal Elettra)
--  Cole no Supabase > SQL Editor e clique em "Run". Pode rodar de novo:
--  é idempotente e não mexe nas tabelas do Elettra Projetos.
-- =====================================================================

-- Clientes
create table if not exists public.vendas_clientes (
  id          bigint generated always as identity primary key,
  nome        text not null,
  cpf_cnpj    text,
  telefone    text,
  email       text,
  cidade      text,
  uf          text check (uf is null or char_length(uf) = 2),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- Estações (cada unidade física; sem venda = estoque)
create table if not exists public.vendas_estacoes (
  id                    bigint generated always as identity primary key,
  numero_serie          text unique,
  fabricante            text,
  modelo                text not null,
  potencia_kw           numeric(8,2) not null check (potencia_kw > 0),
  tipo_corrente         text not null check (tipo_corrente in ('AC','DC')),
  tipo_conector         text not null default 'Tipo 2',
  quantidade_conectores int  not null default 1 check (quantidade_conectores >= 1),
  observacoes           text,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

-- Vendas (uma estação por venda)
create table if not exists public.vendas (
  id                 bigint generated always as identity primary key,
  cliente_id         bigint not null references public.vendas_clientes(id) on delete restrict,
  estacao_id         bigint not null unique references public.vendas_estacoes(id) on delete restrict,
  data_venda         date not null default current_date,
  valor_equipamento  numeric(12,2) not null default 0 check (valor_equipamento >= 0),
  valor_instalacao   numeric(12,2) not null default 0 check (valor_instalacao >= 0),
  desconto           numeric(12,2) not null default 0 check (desconto >= 0),
  valor_total        numeric(12,2) generated always as (valor_equipamento + valor_instalacao - desconto) stored,
  forma_pagamento    text,
  vendedor           text,
  status             text not null default 'fechada' check (status in ('orcamento','fechada','cancelada')),
  observacoes        text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index if not exists vendas_data_idx on public.vendas (data_venda);
create index if not exists vendas_cliente_idx on public.vendas (cliente_id);

-- Instalações (no máximo uma por venda)
create table if not exists public.vendas_instalacoes (
  id              bigint generated always as identity primary key,
  venda_id        bigint not null unique references public.vendas(id) on delete cascade,
  endereco        text not null,
  cidade          text,
  uf              text check (uf is null or char_length(uf) = 2),
  status          text not null default 'pendente'
                  check (status in ('pendente','agendada','em_andamento','concluida','cancelada')),
  data_agendada   date,
  data_concluida  date,
  tecnico         text,
  observacoes     text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

-- updated_at automático
create or replace function public.vendas_tocar_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- Ao concluir a instalação sem data, usa a data de hoje
create or replace function public.vendas_instalacao_conclui() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.status = 'concluida' and new.data_concluida is null then
    new.data_concluida := current_date;
  end if;
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['vendas_clientes','vendas_estacoes','vendas','vendas_instalacoes'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_updated', t);
    execute format('create trigger %I before update on public.%I for each row execute function public.vendas_tocar_updated_at()', t || '_updated', t);
  end loop;
end $$;

drop trigger if exists vendas_instalacoes_conclui on public.vendas_instalacoes;
create trigger vendas_instalacoes_conclui before insert or update on public.vendas_instalacoes
  for each row execute function public.vendas_instalacao_conclui();

-- Segurança (RLS): só quem está logado (mesmos usuários do Elettra Projetos)
alter table public.vendas_clientes    enable row level security;
alter table public.vendas_estacoes    enable row level security;
alter table public.vendas             enable row level security;
alter table public.vendas_instalacoes enable row level security;

drop policy if exists "logado_tudo_vendas_clientes" on public.vendas_clientes;
create policy "logado_tudo_vendas_clientes" on public.vendas_clientes
  for all to authenticated using (true) with check (true);
drop policy if exists "logado_tudo_vendas_estacoes" on public.vendas_estacoes;
create policy "logado_tudo_vendas_estacoes" on public.vendas_estacoes
  for all to authenticated using (true) with check (true);
drop policy if exists "logado_tudo_vendas" on public.vendas;
create policy "logado_tudo_vendas" on public.vendas
  for all to authenticated using (true) with check (true);
drop policy if exists "logado_tudo_vendas_instalacoes" on public.vendas_instalacoes;
create policy "logado_tudo_vendas_instalacoes" on public.vendas_instalacoes
  for all to authenticated using (true) with check (true);

-- Quem não está logado não acessa nada
revoke all on public.vendas_clientes, public.vendas_estacoes, public.vendas, public.vendas_instalacoes from anon;
