-- Catálogo. Debe coincidir con src/data (lo comprueba tests/catalog.test.ts).
insert into public.cars (id, name, category, max_speed) values
  ('alisio-r4', 'Alisio R4', 'Rally 4', 48),
  ('nublo-r3', 'Nublo R3', 'Rally 3', 51),
  ('calima-r2', 'Calima R2', 'Rally 2', 55),
  ('tamadaba-clasico', 'Tamadaba Clásico', 'Rally clásico', 49);

insert into public.stages (id, name, length_m, splits) values
  ('valleseco-artenara', 'Valleseco – Artenara', 15270, 16);
