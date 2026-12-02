-- =====================================================================
--  Atualização: lembretes e etiquetas (urgente, importante, aguardando)
--  Cole no Supabase > SQL Editor > New query e clique em "Run".
--  Pode rodar mais de uma vez sem problema. Não apaga nenhum dado.
-- =====================================================================

-- novo campo "etiqueta" (vazio = normal)
alter table public.registros add column if not exists etiqueta text;

-- novo tipo de registro "lembrete"
alter table public.registros drop constraint if exists registros_tipo_check;
alter table public.registros add constraint registros_tipo_check
  check (tipo in ('compra','servico','despesa','entrega','tarefa','lembrete','marco',
                  'reuniao','problema','documento','contato','nota'));

-- valores aceitos na etiqueta
alter table public.registros drop constraint if exists registros_etiqueta_check;
alter table public.registros add constraint registros_etiqueta_check
  check (etiqueta in ('urgente','importante','aguardando'));
