using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace RestaurantOrder.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class HardenAccountsBeforeLaunch : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // Yinelenmiş etkin üyelik varsa en yenisi kalır; tekil dizin ancak o zaman kurulabilir.
            migrationBuilder.Sql("""
                UPDATE iam.memberships m SET is_active = false, status = 3, updated_at_utc = now(), concurrency_token = gen_random_uuid()
                WHERE m.is_active AND EXISTS (
                    SELECT 1 FROM iam.memberships newer
                    WHERE newer.is_active AND newer.tenant_id = m.tenant_id AND newer.user_id = m.user_id AND newer.branch_id IS NOT DISTINCT FROM m.branch_id
                      AND (newer.created_at_utc, newer.id) > (m.created_at_utc, m.id));
                """);

            migrationBuilder.CreateIndex(
                name: "ux_memberships_active_scope",
                schema: "iam",
                table: "memberships",
                columns: new[] { "tenant_id", "user_id", "branch_id" },
                unique: true,
                filter: "is_active")
                .Annotation("Npgsql:NullsDistinct", false);

            migrationBuilder.Sql("""
                -- Parolayla giriş: birden çok üyelikte seçim rastgele değildir; en yetkili ve en eski olan geçerlidir.
                CREATE OR REPLACE FUNCTION iam.lookup_membership_for_login(p_tenant_id uuid, p_user_id uuid)
                RETURNS TABLE (membership_id uuid, tenant_id uuid, user_id uuid, role text, branch_id uuid, is_active boolean)
                LANGUAGE plpgsql SECURITY DEFINER SET search_path = iam, pg_temp AS $$
                BEGIN
                    RETURN QUERY
                    SELECT m.id, m.tenant_id, m.user_id, m.role::text, m.branch_id, m.is_active
                    FROM iam.memberships m
                    JOIN tenancy.tenants t ON t.id = m.tenant_id AND t.status = 'Active'
                    WHERE m.tenant_id = p_tenant_id AND m.user_id = p_user_id AND m.is_active
                    ORDER BY m.role, m.created_at_utc, m.id
                    LIMIT 1;
                END; $$;

                -- Oturum yenileme: yalnızca oturumun açıldığı üyelik.
                CREATE OR REPLACE FUNCTION iam.lookup_membership_for_session(p_session_id uuid)
                RETURNS TABLE (membership_id uuid, tenant_id uuid, user_id uuid, role text, branch_id uuid, is_active boolean)
                LANGUAGE plpgsql SECURITY DEFINER SET search_path = iam, pg_temp AS $$
                BEGIN
                    RETURN QUERY
                    SELECT m.id, m.tenant_id, m.user_id, m.role::text, m.branch_id, m.is_active
                    FROM iam.sessions s
                    JOIN iam.memberships m ON m.id = s.membership_id AND m.user_id = s.user_id AND m.tenant_id = s.tenant_id
                    JOIN tenancy.tenants t ON t.id = m.tenant_id AND t.status = 'Active'
                    WHERE s.id = p_session_id AND m.is_active;
                END; $$;
                REVOKE ALL ON FUNCTION iam.lookup_membership_for_session(uuid) FROM PUBLIC;
                GRANT EXECUTE ON FUNCTION iam.lookup_membership_for_session(uuid) TO restaurant_app_runtime;

                -- Parola kilidi hesabın durumunu değiştirmez: açık oturumlar ve PIN sürer, süre dolunca sayaç yeniden başlar.
                CREATE OR REPLACE FUNCTION iam.record_failed_login_attempt(
                    p_user_id uuid, p_max_attempts integer, p_lockout_minutes integer, p_now_utc timestamptz
                ) RETURNS TABLE (new_failed_attempts integer, new_status integer, new_lockout_end timestamptz)
                LANGUAGE plpgsql SECURITY DEFINER SET search_path = iam, pg_temp AS $$
                DECLARE v_attempts integer;
                BEGIN
                    SELECT CASE WHEN u.lockout_end_utc <= p_now_utc THEN 1 ELSE u.failed_login_attempts + 1 END
                    INTO v_attempts FROM iam.users u WHERE u.id = p_user_id FOR UPDATE;

                    RETURN QUERY
                    UPDATE iam.users u
                    SET failed_login_attempts = v_attempts,
                        lockout_end_utc = CASE
                            WHEN v_attempts >= p_max_attempts THEN p_now_utc + (p_lockout_minutes * INTERVAL '1 minute')
                            WHEN u.lockout_end_utc <= p_now_utc THEN NULL
                            ELSE u.lockout_end_utc END,
                        updated_at_utc = p_now_utc,
                        concurrency_token = gen_random_uuid()
                    WHERE u.id = p_user_id
                    RETURNING u.failed_login_attempts, u.status, u.lockout_end_utc;
                END; $$;

                -- Parola değişince kişinin bütün işletmelerdeki oturumları kapanır; RLS yalnızca birini görürdü.
                CREATE OR REPLACE FUNCTION iam.revoke_all_user_sessions(p_user_id uuid, p_reason text, p_now_utc timestamptz)
                RETURNS TABLE (session_id uuid)
                LANGUAGE plpgsql SECURITY DEFINER SET search_path = iam, pg_temp AS $$
                BEGIN
                    UPDATE iam.refresh_tokens rt SET is_revoked = true, revoked_at_utc = p_now_utc
                    FROM iam.sessions s WHERE rt.session_id = s.id AND s.user_id = p_user_id AND rt.is_revoked = false;

                    RETURN QUERY
                    UPDATE iam.sessions s SET is_revoked = true, revocation_reason = p_reason, revoked_at_utc = p_now_utc
                    WHERE s.user_id = p_user_id AND s.is_revoked = false
                    RETURNING s.id;
                END; $$;
                REVOKE ALL ON FUNCTION iam.revoke_all_user_sessions(uuid, text, timestamptz) FROM PUBLIC;
                GRANT EXECUTE ON FUNCTION iam.revoke_all_user_sessions(uuid, text, timestamptz) TO restaurant_app_runtime;

                -- Eski kuralın kilitli bıraktığı hesaplar.
                UPDATE iam.users SET status = 2 WHERE status = 3 AND lockout_end_utc IS NOT NULL;
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            // Değişen işlevler önceki sürümle de uyumludur ve güvenlik düzeltmesi taşır; geri alınmaz.
            migrationBuilder.Sql("DROP FUNCTION IF EXISTS iam.revoke_all_user_sessions(uuid, text, timestamptz); DROP FUNCTION IF EXISTS iam.lookup_membership_for_session(uuid);");

            migrationBuilder.DropIndex(
                name: "ux_memberships_active_scope",
                schema: "iam",
                table: "memberships");
        }
    }
}
