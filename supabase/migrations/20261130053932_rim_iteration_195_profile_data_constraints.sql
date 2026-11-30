alter table public.profiles
  add constraint profiles_bio_length
  check (bio is null or char_length(bio) <= 500)
  not valid;

alter table public.profiles
  add constraint profiles_name_color_format
  check (name_color ~ '^#[0-9A-Fa-f]{6}$')
  not valid;

alter table public.profiles validate constraint profiles_bio_length;
alter table public.profiles validate constraint profiles_name_color_format;
