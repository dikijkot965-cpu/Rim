import { Err, Ok } from "../../core/result.js";
class ProfileRepository {
  constructor(client) {
    this.client = client;
  }
  async getByIds(ids) {
    const unique = [...new Set((ids || []).filter(Boolean).map(String))];
    if (!unique.length) return Ok({});
    try {
      const { data, error } = await this.client.from("profiles").select("id,username,display_name,avatar_url,avatar_path,bio,name_color,cover_path,profile_visibility,show_online").in("id", unique);
      if (error) return Err(error);
      const result = {};
      for (const row of data || []) {
        if (row?.id != null) result[row.id] = row;
      }
      return Ok(result);
    } catch (error) {
      return Err(error);
    }
  }
  async getByUsername(username) {
    const name = String(username || "").trim().replace(/^@+/, "").toLowerCase();
    if (!name) return Err(new Error("Username \u043F\u0443\u0441\u0442."));
    try {
      const { data, error } = await this.client.from("profiles").select("id,username,display_name,avatar_url,avatar_path,bio,name_color,cover_path,profile_visibility,show_online").eq("username", name).maybeSingle();
      if (error) return Err(error);
      if (!data) return Err(new Error("\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D."));
      return Ok(data);
    } catch (error) {
      return Err(error);
    }
  }
}
export {
  ProfileRepository
};
