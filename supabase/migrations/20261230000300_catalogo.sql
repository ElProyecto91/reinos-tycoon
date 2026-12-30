-- Catálogo. Debe coincidir con src/data (lo comprueba tests/catalog.test.ts).
insert into public.cars (id, name, category, max_speed) values
  ('peugiot-208-r4', 'Peugiot 208 R4', 'Rally 4', 48),
  ('citroem-saxo-n2', 'Citroem Saxo VTZ', 'Grupo N', 45),
  ('skoba-favia-r2', 'Skoba Favia R2', 'Rally 2', 54),
  ('toyoda-yariz-r2', 'Toyoda Yariz R2', 'Rally 2', 55),
  ('subaro-impresa-n4', 'Subaro Impresa STi', 'Grupo N4', 54),
  ('mitsubichi-evo-n4', 'Mitsubichi Lanzer Evo IX', 'Grupo N4', 54),
  ('bmv-m3-e30', 'BMV M3 E30', 'Histórico', 50);

insert into public.stages (id, name, length_m, splits) values
  ('valleseco-artenara', 'Valleseco – Artenara', 15270, 16);
