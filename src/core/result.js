const Ok = (value) => Object.freeze({ ok: true, value });
const Err = (error) => Object.freeze({ ok: false, error });
const fromSupabase = ({ data, error }) => error ? Err(error) : Ok(data);
export {
  Err,
  Ok,
  fromSupabase
};
