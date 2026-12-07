import { createClient } from "npm:@supabase/supabase-js@2.86.0";

const site = "https://dansolutions.foamyonyx32.chatgpt.site";
const headers = {
  "Access-Control-Allow-Origin": site,
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
  "Content-Type": "application/json",
  "Vary": "Origin",
};
const reply = (status: number, body: object) =>
  new Response(JSON.stringify(body), { status, headers });
const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;

function generarClave() {
  return "Aa1!" + Array.from(crypto.getRandomValues(new Uint8Array(18)),
    byte => byte.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (request.method !== "POST") return reply(405, { message: "Método no permitido." });

  const token = request.headers.get("Authorization")?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) return reply(401, { message: "Inicia sesión de nuevo." });

  const url = Deno.env.get("SUPABASE_URL");
  const publicKey = Deno.env.get("SUPABASE_ANON_KEY");
  const adminKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !publicKey || !adminKey) return reply(503, { message: "Alta de usuarios no disponible." });

  const auth = { autoRefreshToken: false, persistSession: false };
  const session = createClient(url, publicKey, {
    auth, global: { headers: { Authorization: "Bearer " + token } },
  });
  const { data: identity, error: sessionError } = await session.auth.getUser(token);
  if (sessionError || !identity.user) return reply(401, { message: "Inicia sesión de nuevo." });

  const body = await request.json().catch(() => null);
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  const name = typeof body?.nombre === "string" ? body.nombre.trim().slice(0, 120) : "";
  if (body?.accion === "crear_empresa") {
    const { data: allowed, error: accessError } = await session.rpc("es_superadministrador");
    if (accessError || allowed !== true) return reply(403, { message: "Solo el superadministrador puede registrar empresas." });
    const empresa = body.empresa;
    if (!empresa || typeof empresa.nombre !== "string" || !empresa.nombre.trim() || empresa.nombre.length > 200 ||
        !/^\d{13}$/.test(empresa.ruc) || !["activa","inactiva"].includes(empresa.estado) ||
        !["demo","cliente"].includes(empresa.tipo) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254)
      return reply(400, { message: "Revisa los datos de la empresa y el correo." });
    const admin = createClient(url, adminKey, { auth });
    const password = generarClave();
    const account = await admin.auth.admin.createUser({ email, password, email_confirm: true, app_metadata: { dan_clave_temporal: true } });
    if (account.error || !account.data.user) {
      const duplicate = ["email_exists","user_already_exists"].includes(account.error?.code || "");
      return reply(duplicate ? 409 : 400, { message: duplicate ? "Ese correo ya tiene una cuenta. Selecciona Usar cuenta existente." : "No se pudo crear el administrador. Revisa el correo." });
    }
    const { data, error, status } = await session.rpc("dan_crear_empresa_administrada", {
      nombre: empresa.nombre, ruc: empresa.ruc, estado: empresa.estado, tipo: empresa.tipo, correo: email
    });
    if (error) {
      if (error.code && /^[0-9A-Z]{5}$/.test(error.code) && status < 500) {
        const cleanup = await admin.auth.admin.deleteUser(account.data.user.id);
        if (!cleanup.error) return reply(400, { message: "No se registró la empresa. Revisa el RUC y los datos antes de reintentar." });
      }
      return reply(503, { message: "No se pudo confirmar el registro. Revisa la lista de empresas y la cuenta antes de reintentar." });
    }
    return reply(201, { empresa_id: data, password });
  }
  const invitation = body?.modo === "invitacion";
  const company = body?.empresa_id;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 ||
      typeof company !== "string" || !uuid.test(company)) {
    return reply(400, { message: "Revisa el correo y la empresa seleccionada." });
  }

  const [superUser, manager, license] = await Promise.all([
    session.rpc("es_superadministrador"),
    session.rpc("es_administrador_empresa", { p_empresa_id: company }),
    session.rpc("licencia_vigente", { p_empresa_id: company }),
  ]);
  if (superUser.error || manager.error || license.error) {
    return reply(503, { message: "No se pudo comprobar el acceso a la empresa." });
  }
  if (!(superUser.data === true || manager.data === true) || license.data !== true) {
    return reply(403, { message: "Se requiere permiso de administración y una licencia vigente." });
  }
  const role = body.rol === "administrador" && superUser.data === true ? "administrador" : "usuario";

  const [plan, active] = await Promise.all([
    session.from("licencias").select("limite_usuarios").eq("empresa_id", company).maybeSingle(),
    session.from("usuarios_empresas").select("id", { count: "exact", head: true })
      .eq("empresa_id", company).eq("estado", "activo"),
  ]);
  if (plan.error || active.error) return reply(503, { message: "No se pudo comprobar el cupo." });
  if (plan.data && active.count !== null && active.count >= plan.data.limite_usuarios) {
    const { data: companyRow, error } = await session.from("empresas").select("tipo").eq("id", company).single();
    if (error || !companyRow) return reply(503, { message: "No se pudo comprobar el tipo de empresa." });
    if (companyRow.tipo !== "demo") return reply(409, { message: "Se alcanzó el cupo de usuarios." });
  }

  const admin = createClient(url, adminKey, { auth });
  const password = generarClave();
  const metadata = name ? { nombre: name } : {};
  const { data: created, error: createError } = invitation
    ? await admin.auth.admin.inviteUserByEmail(email, { redirectTo: site + "/recuperar.html", data: metadata })
    : await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: metadata,
        app_metadata: role === "administrador" ? { dan_clave_temporal: true } : {} });
  if (createError || !created.user) {
    if (createError?.code === "email_exists" || createError?.code === "user_already_exists") {
      return reply(409, { message: "El correo ya tiene una cuenta. Usa Asignar usuario existente." });
    }
    return reply(400, { message: invitation
      ? "No se pudo enviar la invitación. Revisa el correo y la configuración SMTP de Supabase."
      : "Supabase no pudo crear la cuenta. Revisa el correo." });
  }

  // La sesión del administrador conserva las políticas y el trigger de cupo.
  const { error, status } = await session.from("usuarios_empresas").insert({
    usuario_id: created.user.id, empresa_id: company, rol: role, estado: "activo",
  });
  if (error) {
    // Solo revertir un rechazo explícito de PostgreSQL. Una respuesta ambigua requiere revisión.
    if (!invitation && (status === 400 || status === 403 || status === 409)) {
      const { error: cleanupError } = await admin.auth.admin.deleteUser(created.user.id);
      if (!cleanupError) return reply(409, { message: "Se revirtió el alta. Revisa los cupos y la licencia." });
    }
    return reply(503, { message: "El alta quedó incompleta. Revisa la cuenta en Supabase Auth antes de reintentar." });
  }
  return invitation ? reply(201, { invitation: true }) : reply(201, { password });
});
