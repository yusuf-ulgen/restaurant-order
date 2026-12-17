using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace RestaurantOrder.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddOnlinePayments : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "is_online",
                schema: "tenancy",
                table: "bill_payments",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.CreateTable(
                name: "online_payments",
                schema: "tenancy",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    tenant_id = table.Column<Guid>(type: "uuid", nullable: false),
                    branch_id = table.Column<Guid>(type: "uuid", nullable: false),
                    dining_session_id = table.Column<Guid>(type: "uuid", nullable: false),
                    amount_minor_units = table.Column<long>(type: "bigint", nullable: false),
                    tip_minor_units = table.Column<long>(type: "bigint", nullable: false),
                    currency = table.Column<string>(type: "character varying(3)", maxLength: 3, nullable: false),
                    status = table.Column<int>(type: "integer", nullable: false),
                    provider_token = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: true),
                    page_url = table.Column<string>(type: "character varying(1000)", maxLength: 1000, nullable: true),
                    provider_payment_id = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: true),
                    provider_transaction_id = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: true),
                    failure_code = table.Column<string>(type: "character varying(60)", maxLength: 60, nullable: true),
                    bill_payment_id = table.Column<Guid>(type: "uuid", nullable: true),
                    commission_basis_points = table.Column<int>(type: "integer", nullable: false),
                    commission_fixed_minor_units = table.Column<long>(type: "bigint", nullable: false),
                    commission_minor_units = table.Column<long>(type: "bigint", nullable: false),
                    idempotency_key = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    request_fingerprint = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    check_count = table.Column<int>(type: "integer", nullable: false),
                    next_check_at_utc = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    created_at_utc = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    expires_at_utc = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    completed_at_utc = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    concurrency_token = table.Column<Guid>(type: "uuid", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_online_payments", x => x.id);
                    table.CheckConstraint("ck_online_payments_amount", "amount_minor_units > 0 AND tip_minor_units >= 0 AND commission_minor_units BETWEEN 0 AND amount_minor_units");
                    table.CheckConstraint("ck_online_payments_recorded", "(status = 4) = (bill_payment_id IS NOT NULL)");
                    table.CheckConstraint("ck_online_payments_status", "status IN (1, 2, 3, 4, 5, 6, 7)");
                    table.ForeignKey(
                        name: "fk_online_payments_bill_payment",
                        column: x => x.bill_payment_id,
                        principalSchema: "tenancy",
                        principalTable: "bill_payments",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_online_payments_dining_session",
                        columns: x => new { x.tenant_id, x.branch_id, x.dining_session_id },
                        principalSchema: "tenancy",
                        principalTable: "dining_sessions",
                        principalColumns: new[] { "tenant_id", "branch_id", "id" },
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "payment_accounts",
                schema: "tenancy",
                columns: table => new
                {
                    tenant_id = table.Column<Guid>(type: "uuid", nullable: false),
                    protected_api_key = table.Column<string>(type: "character varying(600)", maxLength: 600, nullable: false),
                    protected_secret_key = table.Column<string>(type: "character varying(600)", maxLength: 600, nullable: false),
                    api_key_hint = table.Column<string>(type: "character varying(4)", maxLength: 4, nullable: false),
                    billing_address = table.Column<string>(type: "character varying(250)", maxLength: 250, nullable: false),
                    billing_city = table.Column<string>(type: "character varying(60)", maxLength: 60, nullable: false),
                    updated_at_utc = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    concurrency_token = table.Column<Guid>(type: "uuid", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_payment_accounts", x => x.tenant_id);
                    table.ForeignKey(
                        name: "fk_payment_accounts_tenant",
                        column: x => x.tenant_id,
                        principalSchema: "tenancy",
                        principalTable: "tenants",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "online_refunds",
                schema: "tenancy",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    tenant_id = table.Column<Guid>(type: "uuid", nullable: false),
                    branch_id = table.Column<Guid>(type: "uuid", nullable: false),
                    online_payment_id = table.Column<Guid>(type: "uuid", nullable: false),
                    amount_minor_units = table.Column<long>(type: "bigint", nullable: false),
                    tip_minor_units = table.Column<long>(type: "bigint", nullable: false),
                    reason = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: false),
                    requested_by_user_id = table.Column<Guid>(type: "uuid", nullable: false),
                    authorized_by_user_id = table.Column<Guid>(type: "uuid", nullable: false),
                    authorized_by_role = table.Column<string>(type: "character varying(50)", maxLength: 50, nullable: false),
                    status = table.Column<int>(type: "integer", nullable: false),
                    failure_code = table.Column<string>(type: "character varying(60)", maxLength: 60, nullable: true),
                    idempotency_key = table.Column<string>(type: "character varying(140)", maxLength: 140, nullable: false),
                    request_fingerprint = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    created_at_utc = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    next_check_at_utc = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    concurrency_token = table.Column<Guid>(type: "uuid", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_online_refunds", x => x.id);
                    table.CheckConstraint("ck_online_refunds_amount", "amount_minor_units >= 0 AND tip_minor_units >= 0 AND amount_minor_units + tip_minor_units > 0");
                    table.CheckConstraint("ck_online_refunds_status", "status IN (1, 2, 3) AND (status = 1) = (next_check_at_utc IS NOT NULL)");
                    table.ForeignKey(
                        name: "fk_online_refunds_payment",
                        column: x => x.online_payment_id,
                        principalSchema: "tenancy",
                        principalTable: "online_payments",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.AddCheckConstraint(
                name: "ck_bill_payments_online",
                schema: "tenancy",
                table: "bill_payments",
                sql: "NOT is_online OR method = 2");

            migrationBuilder.CreateIndex(
                name: "IX_online_payments_tenant_id_branch_id_dining_session_id",
                schema: "tenancy",
                table: "online_payments",
                columns: new[] { "tenant_id", "branch_id", "dining_session_id" });

            migrationBuilder.CreateIndex(
                name: "ix_online_payments_bill_payment",
                schema: "tenancy",
                table: "online_payments",
                column: "bill_payment_id",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ix_online_payments_branch_created",
                schema: "tenancy",
                table: "online_payments",
                columns: new[] { "tenant_id", "branch_id", "created_at_utc" });

            migrationBuilder.CreateIndex(
                name: "ix_online_payments_completed",
                schema: "tenancy",
                table: "online_payments",
                column: "completed_at_utc",
                filter: "status = 4");

            migrationBuilder.CreateIndex(
                name: "ix_online_payments_due",
                schema: "tenancy",
                table: "online_payments",
                column: "next_check_at_utc",
                filter: "next_check_at_utc IS NOT NULL");

            migrationBuilder.CreateIndex(
                name: "ix_online_payments_idempotency_key",
                schema: "tenancy",
                table: "online_payments",
                columns: new[] { "tenant_id", "idempotency_key" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ix_online_refunds_idempotency_key",
                schema: "tenancy",
                table: "online_refunds",
                columns: new[] { "tenant_id", "idempotency_key" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ux_online_refunds_pending",
                schema: "tenancy",
                table: "online_refunds",
                column: "online_payment_id",
                unique: true,
                filter: "status = 1");

            migrationBuilder.Sql("""
                ALTER TABLE tenancy.payment_accounts ENABLE ROW LEVEL SECURITY;
                ALTER TABLE tenancy.payment_accounts FORCE ROW LEVEL SECURITY;
                CREATE POLICY payment_accounts_isolation_policy ON tenancy.payment_accounts FOR ALL
                    USING (tenant_id = tenancy.get_current_tenant_id()) WITH CHECK (tenant_id = tenancy.get_current_tenant_id());
                ALTER TABLE tenancy.online_payments ENABLE ROW LEVEL SECURITY;
                ALTER TABLE tenancy.online_payments FORCE ROW LEVEL SECURITY;
                CREATE POLICY online_payments_isolation_policy ON tenancy.online_payments FOR ALL
                    USING (tenant_id = tenancy.get_current_tenant_id()) WITH CHECK (tenant_id = tenancy.get_current_tenant_id());
                ALTER TABLE tenancy.online_refunds ENABLE ROW LEVEL SECURITY;
                ALTER TABLE tenancy.online_refunds FORCE ROW LEVEL SECURITY;
                CREATE POLICY online_refunds_isolation_policy ON tenancy.online_refunds FOR ALL
                    USING (tenant_id = tenancy.get_current_tenant_id()) WITH CHECK (tenant_id = tenancy.get_current_tenant_id());

                -- Para kayıtları uygulama rolüyle silinemez.
                REVOKE ALL ON tenancy.payment_accounts, tenancy.online_payments, tenancy.online_refunds FROM restaurant_app_runtime;
                GRANT SELECT, INSERT, UPDATE ON tenancy.payment_accounts, tenancy.online_payments, tenancy.online_refunds TO restaurant_app_runtime;

                -- Sonucu beklenen kayıtları işletmeler arası yalnızca kimlikleriyle üstlenir.
                GRANT SELECT (id, tenant_id, next_check_at_utc), UPDATE (next_check_at_utc) ON tenancy.online_payments, tenancy.online_refunds TO restaurant_queue_gateway;
                CREATE POLICY queue_gateway_online_payments ON tenancy.online_payments TO restaurant_queue_gateway USING (true) WITH CHECK (true);
                CREATE POLICY queue_gateway_online_refunds ON tenancy.online_refunds TO restaurant_queue_gateway USING (true) WITH CHECK (true);
                CREATE FUNCTION tenancy.claim_due_online_payments(p_limit integer, p_claim_seconds integer)
                RETURNS TABLE (kind text, tenant_id uuid, id uuid)
                LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
                    WITH payments AS (
                        UPDATE tenancy.online_payments p SET next_check_at_utc = clock_timestamp() + make_interval(secs => p_claim_seconds)
                        WHERE p.id IN (SELECT d.id FROM tenancy.online_payments d WHERE d.next_check_at_utc <= clock_timestamp()
                            ORDER BY d.next_check_at_utc LIMIT p_limit FOR UPDATE SKIP LOCKED)
                        RETURNING p.tenant_id, p.id),
                    refunds AS (
                        UPDATE tenancy.online_refunds r SET next_check_at_utc = clock_timestamp() + make_interval(secs => p_claim_seconds)
                        WHERE r.id IN (SELECT d.id FROM tenancy.online_refunds d WHERE d.next_check_at_utc <= clock_timestamp()
                            ORDER BY d.next_check_at_utc LIMIT p_limit FOR UPDATE SKIP LOCKED)
                        RETURNING r.tenant_id, r.id)
                    SELECT 'Payment', payments.tenant_id, payments.id FROM payments
                    UNION ALL SELECT 'Refund', refunds.tenant_id, refunds.id FROM refunds;
                $$;
                REVOKE ALL ON FUNCTION tenancy.claim_due_online_payments(integer, integer) FROM PUBLIC;
                GRANT EXECUTE ON FUNCTION tenancy.claim_due_online_payments(integer, integer) TO restaurant_app_runtime;
                GRANT CREATE ON SCHEMA tenancy TO restaurant_queue_gateway;
                ALTER FUNCTION tenancy.claim_due_online_payments(integer, integer) OWNER TO restaurant_queue_gateway;
                REVOKE CREATE ON SCHEMA tenancy FROM restaurant_queue_gateway;

                -- İşletme yalnızca kendi planının komisyon koşullarını okur.
                CREATE FUNCTION platform.current_commission_terms() RETURNS TABLE (basis_points integer, fixed_minor_units bigint, currency text)
                LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
                    SELECT p.commission_basis_points, p.fixed_fee_minor_units, p.currency::text
                    FROM platform.tenant_subscriptions s JOIN platform.subscription_plans p ON p.id = s.plan_id
                    WHERE s.tenant_id = tenancy.get_current_tenant_id();
                $$;

                GRANT SELECT (tenant_id, currency, status, completed_at_utc, amount_minor_units, commission_minor_units) ON tenancy.online_payments TO restaurant_platform_gateway;
                CREATE POLICY platform_gateway_read ON tenancy.online_payments FOR SELECT TO restaurant_platform_gateway USING (true);
                GRANT EXECUTE ON FUNCTION tenancy.get_current_tenant_id() TO restaurant_platform_gateway;
                CREATE FUNCTION platform.tenant_commissions(p_session_id uuid, p_from timestamptz, p_to timestamptz)
                RETURNS TABLE (tenant_id uuid, tenant_name text, currency text, payment_count integer, volume_minor_units bigint, commission_minor_units bigint)
                LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
                BEGIN
                    PERFORM platform.require_session(p_session_id);
                    RETURN QUERY
                    SELECT o.tenant_id, t.name::text, o.currency::text, count(*)::integer, sum(o.amount_minor_units)::bigint, sum(o.commission_minor_units)::bigint
                    FROM tenancy.online_payments o JOIN tenancy.tenants t ON t.id = o.tenant_id
                    WHERE o.status = 4 AND o.completed_at_utc >= p_from AND o.completed_at_utc < p_to
                    GROUP BY o.tenant_id, t.name, o.currency;
                END; $$;
                REVOKE ALL ON FUNCTION platform.current_commission_terms(), platform.tenant_commissions(uuid, timestamptz, timestamptz) FROM PUBLIC;
                GRANT EXECUTE ON FUNCTION platform.current_commission_terms(), platform.tenant_commissions(uuid, timestamptz, timestamptz) TO restaurant_app_runtime;
                GRANT CREATE ON SCHEMA platform TO restaurant_platform_gateway;
                ALTER FUNCTION platform.current_commission_terms() OWNER TO restaurant_platform_gateway;
                ALTER FUNCTION platform.tenant_commissions(uuid, timestamptz, timestamptz) OWNER TO restaurant_platform_gateway;
                REVOKE CREATE ON SCHEMA platform FROM restaurant_platform_gateway;
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("""
                DROP FUNCTION platform.tenant_commissions(uuid, timestamptz, timestamptz);
                DROP FUNCTION platform.current_commission_terms();
                DROP FUNCTION tenancy.claim_due_online_payments(integer, integer);
                """);

            migrationBuilder.DropTable(
                name: "online_refunds",
                schema: "tenancy");

            migrationBuilder.DropTable(
                name: "payment_accounts",
                schema: "tenancy");

            migrationBuilder.DropTable(
                name: "online_payments",
                schema: "tenancy");

            migrationBuilder.DropCheckConstraint(
                name: "ck_bill_payments_online",
                schema: "tenancy",
                table: "bill_payments");

            migrationBuilder.DropColumn(
                name: "is_online",
                schema: "tenancy",
                table: "bill_payments");
        }
    }
}
