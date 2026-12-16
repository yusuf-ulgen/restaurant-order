using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace RestaurantOrder.Infrastructure.Persistence.Migrations;

/// <summary>
/// Süper Admin paneli (Faz 15). İşletmeler arası okuma yalnızca <c>platform</c> şemasındaki işlevlerle yapılır; her
/// işlev etkin bir platform oturumu ister. İşlevlerin sahibi giriş yapamayan ve RLS'i aşamayan ayrı bir roldür.
/// </summary>
[DbContext(typeof(RestaurantOrderDbContext))]
[Migration("20261217090000_AddPlatformAdministration")]
public sealed class AddPlatformAdministration : Migration
{
    private static readonly string[] SessionFunctions =
    [
        "list_tenants(uuid, text, text, uuid, integer, integer)",
        "tenant_volumes(uuid, timestamptz, timestamptz)",
        "save_plan(uuid, uuid, text, bigint, text, integer, bigint, boolean, uuid)",
        "assign_plan(uuid, uuid, uuid)",
        "search_audit(uuid, uuid, text, text, timestamptz, uuid, integer)",
        "queue_health(uuid)"
    ];

    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            DO $$ BEGIN
                IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'restaurant_platform_gateway') THEN
                    CREATE ROLE restaurant_platform_gateway NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
                END IF;
            END $$;

            CREATE SCHEMA platform;
            REVOKE ALL ON SCHEMA platform FROM PUBLIC;
            GRANT USAGE ON SCHEMA platform TO restaurant_app_runtime, restaurant_platform_gateway;

            CREATE TABLE platform.subscription_plans (
                id uuid PRIMARY KEY,
                name varchar(80) NOT NULL,
                monthly_fee_minor_units bigint NOT NULL,
                currency varchar(3) NOT NULL,
                commission_basis_points integer NOT NULL,
                fixed_fee_minor_units bigint NOT NULL,
                is_active boolean NOT NULL,
                created_at_utc timestamptz NOT NULL,
                updated_at_utc timestamptz NOT NULL,
                concurrency_token uuid NOT NULL,
                CONSTRAINT ck_subscription_plans_amounts CHECK (
                    monthly_fee_minor_units >= 0 AND fixed_fee_minor_units >= 0 AND commission_basis_points BETWEEN 0 AND 10000)
            );
            CREATE UNIQUE INDEX ux_subscription_plans_name ON platform.subscription_plans (lower(name));

            CREATE TABLE platform.tenant_subscriptions (
                tenant_id uuid PRIMARY KEY REFERENCES tenancy.tenants (id) ON DELETE CASCADE,
                plan_id uuid NOT NULL REFERENCES platform.subscription_plans (id) ON DELETE RESTRICT,
                started_at_utc timestamptz NOT NULL
            );
            CREATE INDEX ix_tenant_subscriptions_plan ON platform.tenant_subscriptions (plan_id);

            CREATE TABLE platform.audit_events (
                id uuid PRIMARY KEY,
                event_type varchar(100) NOT NULL,
                actor_user_id uuid NULL,
                tenant_id uuid NULL,
                ip_address varchar(64) NULL,
                details_json jsonb NULL,
                created_at_utc timestamptz NOT NULL
            );
            CREATE INDEX ix_platform_audit_events_created ON platform.audit_events (created_at_utc DESC, id DESC);

            CREATE FUNCTION platform.prevent_audit_change() RETURNS trigger LANGUAGE plpgsql AS $$
            BEGIN RAISE EXCEPTION 'Platform audit events are append-only.'; END; $$;
            CREATE TRIGGER trg_platform_audit_append_only BEFORE UPDATE OR DELETE ON platform.audit_events
                FOR EACH ROW EXECUTE FUNCTION platform.prevent_audit_change();

            -- Uygulama rolü tablolara doğrudan erişmez.
            REVOKE ALL ON ALL TABLES IN SCHEMA platform FROM PUBLIC, restaurant_app_runtime;
            GRANT SELECT, INSERT, UPDATE ON platform.subscription_plans, platform.tenant_subscriptions TO restaurant_platform_gateway;
            GRANT SELECT, INSERT ON platform.audit_events TO restaurant_platform_gateway;

            GRANT USAGE ON SCHEMA tenancy, iam TO restaurant_platform_gateway;
            GRANT SELECT (id, name, slug, status, created_at, concurrency_token) ON tenancy.tenants TO restaurant_platform_gateway;
            GRANT SELECT (tenant_id, status) ON tenancy.branches, tenancy.dining_sessions TO restaurant_platform_gateway;
            GRANT SELECT (tenant_id, currency, total_minor_units, status, finalized_at_utc) ON tenancy.bills TO restaurant_platform_gateway;
            GRANT SELECT (status, created_at) ON tenancy.operational_outbox, tenancy.notification_deliveries TO restaurant_platform_gateway;
            GRANT SELECT (status, created_at_utc) ON tenancy.print_jobs, iam.identity_notifications_outbox TO restaurant_platform_gateway;
            GRANT SELECT ON iam.security_audit_events TO restaurant_platform_gateway;
            GRANT SELECT (id, email) ON iam.users TO restaurant_platform_gateway;
            GRANT SELECT (id, user_id, is_revoked, expires_at_utc) ON iam.platform_sessions TO restaurant_platform_gateway;

            CREATE POLICY platform_gateway_read ON tenancy.tenants FOR SELECT TO restaurant_platform_gateway USING (true);
            CREATE POLICY platform_gateway_read ON tenancy.branches FOR SELECT TO restaurant_platform_gateway USING (true);
            CREATE POLICY platform_gateway_read ON tenancy.dining_sessions FOR SELECT TO restaurant_platform_gateway USING (true);
            CREATE POLICY platform_gateway_read ON tenancy.bills FOR SELECT TO restaurant_platform_gateway USING (true);
            CREATE POLICY platform_gateway_read ON tenancy.operational_outbox FOR SELECT TO restaurant_platform_gateway USING (true);
            CREATE POLICY platform_gateway_read ON tenancy.notification_deliveries FOR SELECT TO restaurant_platform_gateway USING (true);
            CREATE POLICY platform_gateway_read ON tenancy.print_jobs FOR SELECT TO restaurant_platform_gateway USING (true);
            CREATE POLICY platform_gateway_read ON iam.identity_notifications_outbox FOR SELECT TO restaurant_platform_gateway USING (true);
            CREATE POLICY platform_gateway_read ON iam.security_audit_events FOR SELECT TO restaurant_platform_gateway USING (true);
            """);

        migrationBuilder.Sql("""
            CREATE FUNCTION platform.require_session(p_session_id uuid) RETURNS void
            LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
            BEGIN
                IF NOT EXISTS (
                    SELECT 1 FROM iam.platform_sessions s
                    WHERE s.id = p_session_id AND NOT s.is_revoked AND s.expires_at_utc > clock_timestamp()) THEN
                    RAISE EXCEPTION 'An active platform session is required.' USING ERRCODE = 'insufficient_privilege';
                END IF;
            END; $$;

            CREATE FUNCTION platform.list_tenants(
                p_session_id uuid, p_search text, p_status text, p_tenant_id uuid, p_limit integer, p_offset integer)
            RETURNS TABLE (tenant_id uuid, name text, slug text, status text, created_at timestamptz, concurrency_token uuid,
                active_branches integer, open_tables integer, plan_id uuid, plan_name text, total_count integer)
            LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
            BEGIN
                PERFORM platform.require_session(p_session_id);
                RETURN QUERY
                SELECT t.id, t.name::text, t.slug::text, t.status::text, t.created_at, t.concurrency_token,
                    (SELECT count(*)::integer FROM tenancy.branches b WHERE b.tenant_id = t.id AND b.status = 'Active'),
                    (SELECT count(*)::integer FROM tenancy.dining_sessions d WHERE d.tenant_id = t.id AND d.status <> 4),
                    pl.id, pl.name::text, (count(*) OVER ())::integer
                FROM tenancy.tenants t
                LEFT JOIN platform.tenant_subscriptions s ON s.tenant_id = t.id
                LEFT JOIN platform.subscription_plans pl ON pl.id = s.plan_id
                WHERE (p_tenant_id IS NULL OR t.id = p_tenant_id)
                  AND (p_status IS NULL OR t.status = p_status)
                  AND (p_search IS NULL OR position(lower(p_search) IN lower(t.name)) > 0 OR position(lower(p_search) IN t.slug) > 0)
                ORDER BY lower(t.name), t.id
                LIMIT p_limit OFFSET p_offset;
            END; $$;

            -- İptal edilmiş hesaplar (4) ciroya girmez.
            CREATE FUNCTION platform.tenant_volumes(p_session_id uuid, p_from timestamptz, p_to timestamptz)
            RETURNS TABLE (tenant_id uuid, tenant_name text, currency text, bill_count integer, volume_minor_units bigint)
            LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
            BEGIN
                PERFORM platform.require_session(p_session_id);
                RETURN QUERY
                SELECT b.tenant_id, t.name::text, b.currency::text, count(*)::integer, sum(b.total_minor_units)::bigint
                FROM tenancy.bills b JOIN tenancy.tenants t ON t.id = b.tenant_id
                WHERE b.finalized_at_utc >= p_from AND b.finalized_at_utc < p_to AND b.status <> 4
                GROUP BY b.tenant_id, t.name, b.currency;
            END; $$;

            -- p_expected NULL ise yeni plan eklenir. Sürüm uyuşmazsa NULL döner.
            CREATE FUNCTION platform.save_plan(
                p_session_id uuid, p_id uuid, p_name text, p_monthly_fee bigint, p_currency text, p_commission integer,
                p_fixed_fee bigint, p_is_active boolean, p_expected uuid) RETURNS uuid
            LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
            DECLARE v_token uuid := gen_random_uuid();
            BEGIN
                PERFORM platform.require_session(p_session_id);
                IF p_expected IS NULL THEN
                    INSERT INTO platform.subscription_plans VALUES (p_id, p_name, p_monthly_fee, p_currency, p_commission,
                        p_fixed_fee, p_is_active, clock_timestamp(), clock_timestamp(), v_token);
                    RETURN v_token;
                END IF;
                UPDATE platform.subscription_plans SET name = p_name, monthly_fee_minor_units = p_monthly_fee, currency = p_currency,
                    commission_basis_points = p_commission, fixed_fee_minor_units = p_fixed_fee, is_active = p_is_active,
                    updated_at_utc = clock_timestamp(), concurrency_token = v_token
                WHERE id = p_id AND concurrency_token = p_expected;
                RETURN CASE WHEN FOUND THEN v_token END;
            END; $$;

            CREATE FUNCTION platform.list_plans(p_session_id uuid)
            RETURNS TABLE (id uuid, name text, monthly_fee_minor_units bigint, currency text, commission_basis_points integer,
                fixed_fee_minor_units bigint, is_active boolean, concurrency_token uuid, active_tenants integer)
            LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
            BEGIN
                PERFORM platform.require_session(p_session_id);
                RETURN QUERY
                SELECT p.id, p.name::text, p.monthly_fee_minor_units, p.currency::text, p.commission_basis_points,
                    p.fixed_fee_minor_units, p.is_active, p.concurrency_token,
                    (SELECT count(*)::integer FROM platform.tenant_subscriptions s JOIN tenancy.tenants t ON t.id = s.tenant_id
                     WHERE s.plan_id = p.id AND t.status = 'Active')
                FROM platform.subscription_plans p ORDER BY p.is_active DESC, p.monthly_fee_minor_units, lower(p.name);
            END; $$;

            -- Kapalı plana yeni işletme bağlanmaz; bu durumda false döner.
            CREATE FUNCTION platform.assign_plan(p_session_id uuid, p_tenant_id uuid, p_plan_id uuid) RETURNS boolean
            LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
            BEGIN
                PERFORM platform.require_session(p_session_id);
                INSERT INTO platform.tenant_subscriptions AS s (tenant_id, plan_id, started_at_utc)
                SELECT p_tenant_id, p.id, clock_timestamp() FROM platform.subscription_plans p WHERE p.id = p_plan_id AND p.is_active
                ON CONFLICT (tenant_id) DO UPDATE SET plan_id = EXCLUDED.plan_id, started_at_utc = EXCLUDED.started_at_utc;
                RETURN FOUND;
            END; $$;

            CREATE FUNCTION platform.search_audit(
                p_session_id uuid, p_tenant_id uuid, p_actor text, p_event_type text, p_before timestamptz, p_before_id uuid, p_limit integer)
            RETURNS TABLE (id uuid, source text, event_type text, created_at timestamptz, tenant_id uuid, tenant_name text,
                actor_email text, ip_address text, details_json text)
            LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
            BEGIN
                PERFORM platform.require_session(p_session_id);
                RETURN QUERY
                SELECT e.id, e.source, e.event_type, e.created_at, e.tenant_id, t.name::text, u.email::text, e.ip_address, e.details_json
                FROM (
                    (SELECT a.id, 'Tenant'::text AS source, a.event_type::text, a.created_at_utc AS created_at, a.tenant_id,
                        a.user_id AS actor_id, a.ip_address::text, a.details_json::text
                     FROM iam.security_audit_events a
                     WHERE (p_tenant_id IS NULL OR a.tenant_id = p_tenant_id)
                       AND (p_event_type IS NULL OR a.event_type = p_event_type)
                       AND (p_actor IS NULL OR a.user_id IN (SELECT x.id FROM iam.users x WHERE position(lower(p_actor) IN lower(x.email)) > 0))
                       AND (p_before IS NULL OR (a.created_at_utc, a.id) < (p_before, p_before_id))
                     ORDER BY a.created_at_utc DESC, a.id DESC LIMIT p_limit)
                    UNION ALL
                    (SELECT p.id, 'Platform'::text AS source, p.event_type::text, p.created_at_utc AS created_at, p.tenant_id,
                        p.actor_user_id AS actor_id, p.ip_address::text, p.details_json::text
                     FROM platform.audit_events p
                     WHERE (p_tenant_id IS NULL OR p.tenant_id = p_tenant_id)
                       AND (p_event_type IS NULL OR p.event_type = p_event_type)
                       AND (p_actor IS NULL OR p.actor_user_id IN (SELECT x.id FROM iam.users x WHERE position(lower(p_actor) IN lower(x.email)) > 0))
                       AND (p_before IS NULL OR (p.created_at_utc, p.id) < (p_before, p_before_id))
                     ORDER BY p.created_at_utc DESC, p.id DESC LIMIT p_limit)
                ) e
                LEFT JOIN tenancy.tenants t ON t.id = e.tenant_id
                LEFT JOIN iam.users u ON u.id = e.actor_id
                ORDER BY e.created_at DESC, e.id DESC LIMIT p_limit;
            END; $$;

            -- Başarısız sayısı son 24 saatte oluşan kayıtlardır.
            CREATE FUNCTION platform.queue_health(p_session_id uuid)
            RETURNS TABLE (queue text, pending integer, oldest_pending_at timestamptz, failed integer)
            LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
            DECLARE v_since timestamptz := clock_timestamp() - interval '24 hours';
            BEGIN
                PERFORM platform.require_session(p_session_id);
                RETURN QUERY
                SELECT 'Events'::text, (count(*) FILTER (WHERE q.status IN (1, 2)))::integer, min(q.created_at) FILTER (WHERE q.status IN (1, 2)),
                    (count(*) FILTER (WHERE q.status = 4 AND q.created_at >= v_since))::integer
                FROM tenancy.operational_outbox q WHERE q.status IN (1, 2, 4)
                UNION ALL
                SELECT 'Push', (count(*) FILTER (WHERE q.status IN (0, 1, 3)))::integer, min(q.created_at) FILTER (WHERE q.status IN (0, 1, 3)),
                    (count(*) FILTER (WHERE q.status = 4 AND q.created_at >= v_since))::integer
                FROM tenancy.notification_deliveries q WHERE q.status IN (0, 1, 3, 4)
                UNION ALL
                SELECT 'Identity', (count(*) FILTER (WHERE q.status IN (1, 2)))::integer, min(q.created_at_utc) FILTER (WHERE q.status IN (1, 2)),
                    (count(*) FILTER (WHERE q.status = 4 AND q.created_at_utc >= v_since))::integer
                FROM iam.identity_notifications_outbox q WHERE q.status IN (1, 2, 4)
                UNION ALL
                SELECT 'Printing', (count(*) FILTER (WHERE q.status IN (1, 2, 3)))::integer, min(q.created_at_utc) FILTER (WHERE q.status IN (1, 2, 3)),
                    (count(*) FILTER (WHERE q.status IN (5, 6) AND q.created_at_utc >= v_since))::integer
                FROM tenancy.print_jobs q WHERE q.status IN (1, 2, 3, 5, 6);
            END; $$;

            -- Yalnızca ekleme yapar; giriş ve hesap açma, platform oturumundan önce de kaydedilir.
            CREATE FUNCTION platform.record_audit(p_event_type text, p_actor_user_id uuid, p_tenant_id uuid, p_ip_address text, p_details text) RETURNS void
            LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
                INSERT INTO platform.audit_events VALUES
                    (gen_random_uuid(), p_event_type, p_actor_user_id, p_tenant_id, p_ip_address, p_details::jsonb, clock_timestamp());
            $$;
            """);

        foreach (var function in (string[])[.. SessionFunctions, "list_plans(uuid)", "require_session(uuid)", "record_audit(text, uuid, uuid, text, text)"])
        {
            migrationBuilder.Sql($"""
                REVOKE ALL ON FUNCTION platform.{function} FROM PUBLIC;
                GRANT EXECUTE ON FUNCTION platform.{function} TO restaurant_app_runtime, restaurant_platform_gateway;
                """);
        }

        // Sahiplik devri, hedef rolün şemada geçici CREATE yetkisi olmasını ister.
        migrationBuilder.Sql("GRANT CREATE ON SCHEMA platform TO restaurant_platform_gateway;");
        foreach (var function in (string[])[.. SessionFunctions, "list_plans(uuid)", "require_session(uuid)", "record_audit(text, uuid, uuid, text, text)"])
        {
            migrationBuilder.Sql($"ALTER FUNCTION platform.{function} OWNER TO restaurant_platform_gateway;");
        }
        migrationBuilder.Sql("REVOKE CREATE ON SCHEMA platform FROM restaurant_platform_gateway;");

        migrationBuilder.Sql(TenantStatusGuards(requireActiveTenant: true));
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql(TenantStatusGuards(requireActiveTenant: false));
        migrationBuilder.Sql("""
            DROP SCHEMA platform CASCADE;
            DROP POLICY platform_gateway_read ON tenancy.tenants;
            DROP POLICY platform_gateway_read ON tenancy.branches;
            DROP POLICY platform_gateway_read ON tenancy.dining_sessions;
            DROP POLICY platform_gateway_read ON tenancy.bills;
            DROP POLICY platform_gateway_read ON tenancy.operational_outbox;
            DROP POLICY platform_gateway_read ON tenancy.notification_deliveries;
            DROP POLICY platform_gateway_read ON tenancy.print_jobs;
            DROP POLICY platform_gateway_read ON iam.identity_notifications_outbox;
            DROP POLICY platform_gateway_read ON iam.security_audit_events;
            REVOKE ALL ON ALL TABLES IN SCHEMA tenancy, iam FROM restaurant_platform_gateway;
            REVOKE ALL ON SCHEMA tenancy, iam FROM restaurant_platform_gateway;
            """);
    }

    /// <summary>Askıya alınan işletmenin girişini, oturum yenilemesini ve açık oturumlarını veritabanında durdurur.</summary>
    private static string TenantStatusGuards(bool requireActiveTenant)
    {
        var membershipGuard = requireActiveTenant
            ? "AND EXISTS (SELECT 1 FROM tenancy.tenants t WHERE t.id = m.tenant_id AND t.status = 'Active')"
            : string.Empty;
        var sessionGuard = requireActiveTenant
            ? """
              IF NOT EXISTS (SELECT 1 FROM tenancy.tenants t WHERE t.id = v_session_tenant_id AND t.status = 'Active') THEN
                  RETURN QUERY SELECT false, 'tenant_inactive'::text; RETURN;
              END IF;
              """
            : string.Empty;

        return $"""
            CREATE OR REPLACE FUNCTION iam.lookup_membership_for_login(p_tenant_id uuid, p_user_id uuid)
            RETURNS TABLE (membership_id uuid, tenant_id uuid, user_id uuid, role text, branch_id uuid, is_active boolean)
            LANGUAGE plpgsql SECURITY DEFINER SET search_path = iam, pg_temp AS $$
            BEGIN
                RETURN QUERY
                SELECT m.id, m.tenant_id, m.user_id, m.role::text, m.branch_id, m.is_active
                FROM iam.memberships m
                WHERE m.tenant_id = p_tenant_id AND m.user_id = p_user_id AND m.is_active = true {membershipGuard}
                LIMIT 1;
            END; $$;

            CREATE OR REPLACE FUNCTION iam.validate_token_session(p_session_id uuid, p_user_id uuid, p_security_version integer)
            RETURNS TABLE (is_valid boolean, failure_reason text)
            LANGUAGE plpgsql SECURITY DEFINER SET search_path = iam, pg_temp AS $$
            DECLARE
                v_user_status integer; v_user_sec_ver integer; v_session_tenant_id uuid;
                v_session_revoked boolean; v_session_expires timestamptz; v_session_user_id uuid;
            BEGIN
                SELECT u.status, u.security_version INTO v_user_status, v_user_sec_ver FROM iam.users u WHERE u.id = p_user_id;
                IF NOT FOUND THEN RETURN QUERY SELECT false, 'user_not_found'::text; RETURN; END IF;
                IF v_user_status <> 2 THEN RETURN QUERY SELECT false, 'user_inactive'::text; RETURN; END IF;
                IF v_user_sec_ver <> p_security_version THEN RETURN QUERY SELECT false, 'security_version_mismatch'::text; RETURN; END IF;

                SELECT s.user_id, s.is_revoked, s.expires_at_utc, s.tenant_id
                INTO v_session_user_id, v_session_revoked, v_session_expires, v_session_tenant_id
                FROM iam.sessions s WHERE s.id = p_session_id;
                IF FOUND THEN
                    IF v_session_user_id <> p_user_id THEN RETURN QUERY SELECT false, 'session_user_mismatch'::text; RETURN; END IF;
                    IF v_session_revoked OR v_session_expires <= now() THEN RETURN QUERY SELECT false, 'session_revoked_or_expired'::text; RETURN; END IF;
                    {sessionGuard}
                    RETURN QUERY SELECT true, 'valid'::text; RETURN;
                END IF;

                SELECT ps.user_id, ps.is_revoked, ps.expires_at_utc INTO v_session_user_id, v_session_revoked, v_session_expires
                FROM iam.platform_sessions ps WHERE ps.id = p_session_id;
                IF FOUND THEN
                    IF v_session_user_id <> p_user_id THEN RETURN QUERY SELECT false, 'session_user_mismatch'::text; RETURN; END IF;
                    IF v_session_revoked OR v_session_expires <= now() THEN RETURN QUERY SELECT false, 'platform_session_revoked_or_expired'::text; RETURN; END IF;
                    RETURN QUERY SELECT true, 'valid'::text; RETURN;
                END IF;

                RETURN QUERY SELECT false, 'session_not_found'::text;
            END; $$;
            """;
    }
}
