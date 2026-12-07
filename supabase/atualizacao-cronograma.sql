-- =====================================================================
--  Atualização: cronograma do projeto (dez/2026)
--  Etapas da obra (com início e término), agendamentos (com hora) e a
--  data em que cada item foi concluído, para calcular atrasos e
--  adiantamentos.
--  Cole no Supabase > SQL Editor > New query e clique em "Run".
--  Pode rodar mais de uma vez sem problema. Não apaga nenhum dado.
-- =====================================================================

-- campos novos dos registros
alter table public.registros add column if not exists data_inicio    date;  -- início previsto (etapas)
alter table public.registros add column if not exists hora           time;  -- hora (agendamentos)
alter table public.registros add column if not exists data_conclusao date;  -- quando foi concluído de fato

-- tipos novos: etapa (do cronograma) e agendamento
alter table public.registros drop constraint if exists registros_tipo_check;
alter table public.registros add constraint registros_tipo_check
  check (tipo in ('compra','servico','despesa','entrega','tarefa','lembrete','marco',
                  'reuniao','problema','documento','contato','nota','etapa','agendamento'));

-- data de conclusão automática: marca o dia (horário de Brasília) em que o item virou "concluído"
-- e limpa se ele for reaberto. Uma data informada à mão é mantida.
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

-- itens já concluídos: usa o dia da última alteração como data de conclusão
update public.registros
   set data_conclusao = (updated_at at time zone 'America/Sao_Paulo')::date
 where status = 'concluido' and data_conclusao is null;

create index if not exists registros_inicio_idx on public.registros(data_inicio);

-- avisa a API do Supabase que as colunas mudaram
notify pgrst, 'reload schema';

-- conferência: quantos itens concluídos ganharam data de conclusão
select count(*) as concluidos_com_data from public.registros where data_conclusao is not null;
