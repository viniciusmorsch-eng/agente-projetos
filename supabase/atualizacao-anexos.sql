-- =====================================================================
--  Atualização: anexos nos registros (dez/2026)
--  Fotos, PDFs e documentos mandados pelo WhatsApp ou pela HUD ficam
--  guardados no Supabase Storage (pasta privada "anexos") e cada registro
--  guarda a lista dos seus arquivos.
--  Cole no Supabase > SQL Editor > New query e clique em "Run".
--  Pode rodar mais de uma vez sem problema. Não apaga nenhum dado.
-- =====================================================================

-- lista de arquivos de cada registro: [{caminho, nome, tipo, tamanho}]
alter table public.registros add column if not exists anexos jsonb not null default '[]'::jsonb;

-- pasta privada para os arquivos (até 50 MB por arquivo)
insert into storage.buckets (id, name, public, file_size_limit)
values ('anexos', 'anexos', false, 52428800)
on conflict (id) do nothing;

-- só quem está logado na HUD vê, envia e apaga os arquivos (o agente usa a service_role)
drop policy if exists "anexos_logado_ler" on storage.objects;
create policy "anexos_logado_ler" on storage.objects
  for select to authenticated using (bucket_id = 'anexos');

drop policy if exists "anexos_logado_enviar" on storage.objects;
create policy "anexos_logado_enviar" on storage.objects
  for insert to authenticated with check (bucket_id = 'anexos');

drop policy if exists "anexos_logado_apagar" on storage.objects;
create policy "anexos_logado_apagar" on storage.objects
  for delete to authenticated using (bucket_id = 'anexos');

-- avisa a API do Supabase que a coluna nova existe
notify pgrst, 'reload schema';

-- conferência: deve mostrar a pasta "anexos" (privada)
select id, public, file_size_limit from storage.buckets where id = 'anexos';
