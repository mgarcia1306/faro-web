-- Ejecutar solo en PG efímero. Tabla mínima compatible con el registro comercial real.
create role anon;
create role authenticated;
create role service_role bypassrls;
create table public.faro_informes(mensaje_id text primary key,numero bigint not null,estado text not null);
grant select,update on public.faro_informes to service_role;
insert into public.faro_informes values('<demo>',42,'reservado'),('<otro>',43,'reservado'),('<vencido>',44,'reservado');
\ir ../migrations-proposed/faro_valoracion_informes_propuesto.sql
set role service_role;
do $$
declare h text:=repeat('a',64); r jsonb;
begin
 assert public.faro_informe_token_reservar('<demo>',h);
 assert public.faro_informe_token_reservar('<demo>',h);
 assert not public.faro_informe_token_reservar('<demo>',repeat('b',64));
 assert (public.faro_informe_valorar(h,'info')->>'status')='no_disponible';
 assert (public.faro_informe_valorar(h,'registrar',2::smallint,null)->>'status')='no_disponible';
 update public.faro_informes set estado='aceptado' where mensaje_id='<demo>';
 r:=public.faro_informe_valorar(h,'info');
 assert r=jsonb_build_object('status','disponible','numero',42);
 assert (select valor is null from public.faro_valoracion_informes where mensaje_id='<demo>');
 assert (public.faro_informe_valorar(h,'registrar',4::smallint,null)->>'status')='invalido';
 assert (public.faro_informe_valorar(h,'registrar',2::smallint,repeat('x',501))->>'status')='invalido';
 assert (public.faro_informe_valorar(h,'registrar',2::smallint,null)->>'status')='registrada';
 assert (public.faro_informe_valorar(h,'registrar',2::smallint,null)->>'status')='sin_cambios';
 assert (public.faro_informe_valorar(h,'registrar',3::smallint,'Mejor')->>'status')='actualizada';
 assert (select count(*) from public.faro_valoracion_informes where mensaje_id='<demo>')=1;
 assert (select valor=3 and comentario='Mejor' from public.faro_valoracion_informes where mensaje_id='<demo>');
 assert public.faro_informe_token_reservar('<vencido>',repeat('c',64));
 update public.faro_valoracion_informes set creada_at=now()-interval '31 days',expira_at=now()-interval '1 day' where mensaje_id='<vencido>';
 update public.faro_informes set estado='aceptado' where mensaje_id='<vencido>';
 assert (public.faro_informe_valorar(repeat('c',64),'info')->>'status')='no_disponible';
end $$;
reset role;
do $$
begin
 assert not has_table_privilege('anon','public.faro_valoracion_informes','SELECT');
 assert not has_function_privilege('authenticated','public.faro_informe_valorar(text,text,smallint,text)','EXECUTE');
end $$;
