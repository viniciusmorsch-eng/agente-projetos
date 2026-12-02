-- =====================================================================
--  Atualização: lembretes, etiquetas (urgente, importante, aguardando)
--  e campo de observação.
--  Cole no Supabase > SQL Editor > New query e clique em "Run".
--  Pode rodar mais de uma vez sem problema. Não apaga nenhum dado.
-- =====================================================================

-- novo campo "etiqueta" (vazio = normal)
alter table public.registros add column if not exists etiqueta text;

-- novo campo "observacao" (anotação livre)
alter table public.registros add column if not exists observacao text;

-- novo tipo de registro "lembrete"
alter table public.registros drop constraint if exists registros_tipo_check;
alter table public.registros add constraint registros_tipo_check
  check (tipo in ('compra','servico','despesa','entrega','tarefa','lembrete','marco',
                  'reuniao','problema','documento','contato','nota'));

-- valores aceitos na etiqueta
alter table public.registros drop constraint if exists registros_etiqueta_check;
alter table public.registros add constraint registros_etiqueta_check
  check (etiqueta in ('urgente','importante','aguardando'));

-- avisa a API do Supabase que as colunas mudaram
notify pgrst, 'reload schema';

-- conferência: deve listar "etiqueta" e "observacao"
select column_name from information_schema.columns
where table_schema = 'public' and table_name = 'registros' and column_name in ('etiqueta', 'observacao');
