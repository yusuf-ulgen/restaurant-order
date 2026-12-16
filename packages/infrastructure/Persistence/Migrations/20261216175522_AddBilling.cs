using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace RestaurantOrder.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddBilling : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "day_closings",
                schema: "tenancy",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    tenant_id = table.Column<Guid>(type: "uuid", nullable: false),
                    branch_id = table.Column<Guid>(type: "uuid", nullable: false),
                    sequence_number = table.Column<int>(type: "integer", nullable: false),
                    period_start_utc = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    closed_at_utc = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    report = table.Column<string>(type: "jsonb", nullable: false),
                    closed_by_user_id = table.Column<Guid>(type: "uuid", nullable: false),
                    closed_by_role = table.Column<string>(type: "character varying(50)", maxLength: 50, nullable: false),
                    idempotency_key = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    request_fingerprint = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_day_closings", x => x.id);
                    table.CheckConstraint("ck_day_closings_sequence", "sequence_number >= 1");
                    table.ForeignKey(
                        name: "fk_day_closings_branch",
                        columns: x => new { x.tenant_id, x.branch_id },
                        principalSchema: "tenancy",
                        principalTable: "branches",
                        principalColumns: new[] { "tenant_id", "id" },
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "bills",
                schema: "tenancy",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    tenant_id = table.Column<Guid>(type: "uuid", nullable: false),
                    branch_id = table.Column<Guid>(type: "uuid", nullable: false),
                    dining_session_id = table.Column<Guid>(type: "uuid", nullable: false),
                    currency = table.Column<string>(type: "character varying(3)", maxLength: 3, nullable: false),
                    status = table.Column<int>(type: "integer", nullable: false),
                    discount_type = table.Column<int>(type: "integer", nullable: false),
                    discount_value = table.Column<long>(type: "bigint", nullable: false),
                    discount_reason = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: true),
                    discount_authorized_by = table.Column<Guid>(type: "uuid", nullable: true),
                    gross_minor_units = table.Column<long>(type: "bigint", nullable: false),
                    discount_minor_units = table.Column<long>(type: "bigint", nullable: false),
                    net_minor_units = table.Column<long>(type: "bigint", nullable: false),
                    tax_minor_units = table.Column<long>(type: "bigint", nullable: false),
                    service_charge_minor_units = table.Column<long>(type: "bigint", nullable: false),
                    total_minor_units = table.Column<long>(type: "bigint", nullable: false),
                    tax_breakdown = table.Column<string>(type: "jsonb", nullable: false),
                    collected_minor_units = table.Column<long>(type: "bigint", nullable: false),
                    refunded_minor_units = table.Column<long>(type: "bigint", nullable: false),
                    concurrency_token = table.Column<Guid>(type: "uuid", nullable: false),
                    created_at_utc = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    updated_at_utc = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    finalized_at_utc = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    day_closing_id = table.Column<Guid>(type: "uuid", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_bills", x => x.id);
                    table.UniqueConstraint("AK_bills_tenant_id_branch_id_id", x => new { x.tenant_id, x.branch_id, x.id });
                    table.CheckConstraint("ck_bills_collected", "refunded_minor_units >= 0 AND collected_minor_units >= refunded_minor_units AND (finalized_at_utc IS NOT NULL OR collected_minor_units - refunded_minor_units <= total_minor_units)");
                    table.CheckConstraint("ck_bills_discount", "discount_type IN (0, 1, 2) AND discount_value >= 0 AND discount_minor_units >= 0 AND discount_minor_units <= gross_minor_units");
                    table.CheckConstraint("ck_bills_status", "status IN (1, 2, 3, 4)");
                    table.CheckConstraint("ck_bills_total", "total_minor_units = gross_minor_units - discount_minor_units AND total_minor_units = net_minor_units + tax_minor_units + service_charge_minor_units");
                    table.ForeignKey(
                        name: "fk_bills_day_closing",
                        column: x => x.day_closing_id,
                        principalSchema: "tenancy",
                        principalTable: "day_closings",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_bills_dining_session",
                        columns: x => new { x.tenant_id, x.branch_id, x.dining_session_id },
                        principalSchema: "tenancy",
                        principalTable: "dining_sessions",
                        principalColumns: new[] { "tenant_id", "branch_id", "id" },
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "bill_payments",
                schema: "tenancy",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    tenant_id = table.Column<Guid>(type: "uuid", nullable: false),
                    branch_id = table.Column<Guid>(type: "uuid", nullable: false),
                    bill_id = table.Column<Guid>(type: "uuid", nullable: false),
                    method = table.Column<int>(type: "integer", nullable: false),
                    amount_minor_units = table.Column<long>(type: "bigint", nullable: false),
                    tip_minor_units = table.Column<long>(type: "bigint", nullable: false),
                    tip_destination = table.Column<int>(type: "integer", nullable: true),
                    tip_recipient_user_id = table.Column<Guid>(type: "uuid", nullable: true),
                    cash_tendered_minor_units = table.Column<long>(type: "bigint", nullable: true),
                    reference = table.Column<string>(type: "character varying(50)", maxLength: 50, nullable: true),
                    collected_by_user_id = table.Column<Guid>(type: "uuid", nullable: false),
                    collected_by_role = table.Column<string>(type: "character varying(50)", maxLength: 50, nullable: false),
                    idempotency_key = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    request_fingerprint = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    created_at_utc = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    day_closing_id = table.Column<Guid>(type: "uuid", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_bill_payments", x => x.id);
                    table.CheckConstraint("ck_bill_payments_amount", "amount_minor_units > 0 AND tip_minor_units >= 0");
                    table.CheckConstraint("ck_bill_payments_method", "method IN (1, 2)");
                    table.CheckConstraint("ck_bill_payments_tendered", "cash_tendered_minor_units IS NULL OR (method = 1 AND cash_tendered_minor_units >= amount_minor_units + tip_minor_units)");
                    table.CheckConstraint("ck_bill_payments_tip", "(tip_minor_units = 0) = (tip_destination IS NULL) AND (tip_destination IS NOT DISTINCT FROM 1) = (tip_recipient_user_id IS NOT NULL)");
                    table.ForeignKey(
                        name: "fk_bill_payments_bill",
                        columns: x => new { x.tenant_id, x.branch_id, x.bill_id },
                        principalSchema: "tenancy",
                        principalTable: "bills",
                        principalColumns: new[] { "tenant_id", "branch_id", "id" },
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_bill_payments_day_closing",
                        column: x => x.day_closing_id,
                        principalSchema: "tenancy",
                        principalTable: "day_closings",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "bill_payment_items",
                schema: "tenancy",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    tenant_id = table.Column<Guid>(type: "uuid", nullable: false),
                    payment_id = table.Column<Guid>(type: "uuid", nullable: false),
                    order_item_id = table.Column<Guid>(type: "uuid", nullable: false),
                    quantity = table.Column<int>(type: "integer", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_bill_payment_items", x => x.id);
                    table.CheckConstraint("ck_bill_payment_items_quantity", "quantity >= 1 AND quantity <= 99");
                    table.ForeignKey(
                        name: "fk_bill_payment_items_payment",
                        column: x => x.payment_id,
                        principalSchema: "tenancy",
                        principalTable: "bill_payments",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "bill_refunds",
                schema: "tenancy",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    tenant_id = table.Column<Guid>(type: "uuid", nullable: false),
                    branch_id = table.Column<Guid>(type: "uuid", nullable: false),
                    bill_id = table.Column<Guid>(type: "uuid", nullable: false),
                    payment_id = table.Column<Guid>(type: "uuid", nullable: false),
                    amount_minor_units = table.Column<long>(type: "bigint", nullable: false),
                    tip_minor_units = table.Column<long>(type: "bigint", nullable: false),
                    reason = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: false),
                    requested_by_user_id = table.Column<Guid>(type: "uuid", nullable: false),
                    authorized_by_user_id = table.Column<Guid>(type: "uuid", nullable: false),
                    authorized_by_role = table.Column<string>(type: "character varying(50)", maxLength: 50, nullable: false),
                    idempotency_key = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    request_fingerprint = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    created_at_utc = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    day_closing_id = table.Column<Guid>(type: "uuid", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_bill_refunds", x => x.id);
                    table.CheckConstraint("ck_bill_refunds_amount", "amount_minor_units >= 0 AND tip_minor_units >= 0 AND amount_minor_units + tip_minor_units > 0");
                    table.ForeignKey(
                        name: "fk_bill_refunds_bill",
                        columns: x => new { x.tenant_id, x.branch_id, x.bill_id },
                        principalSchema: "tenancy",
                        principalTable: "bills",
                        principalColumns: new[] { "tenant_id", "branch_id", "id" },
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_bill_refunds_day_closing",
                        column: x => x.day_closing_id,
                        principalSchema: "tenancy",
                        principalTable: "day_closings",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_bill_refunds_payment",
                        column: x => x.payment_id,
                        principalSchema: "tenancy",
                        principalTable: "bill_payments",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "IX_bill_payment_items_payment_id",
                schema: "tenancy",
                table: "bill_payment_items",
                column: "payment_id");

            migrationBuilder.CreateIndex(
                name: "ix_bill_payment_items_order_item",
                schema: "tenancy",
                table: "bill_payment_items",
                columns: new[] { "tenant_id", "order_item_id" });

            migrationBuilder.CreateIndex(
                name: "IX_bill_payments_day_closing_id",
                schema: "tenancy",
                table: "bill_payments",
                column: "day_closing_id");

            migrationBuilder.CreateIndex(
                name: "IX_bill_payments_tenant_id_branch_id_bill_id",
                schema: "tenancy",
                table: "bill_payments",
                columns: new[] { "tenant_id", "branch_id", "bill_id" });

            migrationBuilder.CreateIndex(
                name: "ix_bill_payments_day_closing",
                schema: "tenancy",
                table: "bill_payments",
                columns: new[] { "tenant_id", "branch_id", "day_closing_id" });

            migrationBuilder.CreateIndex(
                name: "ix_bill_payments_tenant_idempotency_key",
                schema: "tenancy",
                table: "bill_payments",
                columns: new[] { "tenant_id", "idempotency_key" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_bill_refunds_day_closing_id",
                schema: "tenancy",
                table: "bill_refunds",
                column: "day_closing_id");

            migrationBuilder.CreateIndex(
                name: "IX_bill_refunds_payment_id",
                schema: "tenancy",
                table: "bill_refunds",
                column: "payment_id");

            migrationBuilder.CreateIndex(
                name: "IX_bill_refunds_tenant_id_branch_id_bill_id",
                schema: "tenancy",
                table: "bill_refunds",
                columns: new[] { "tenant_id", "branch_id", "bill_id" });

            migrationBuilder.CreateIndex(
                name: "ix_bill_refunds_day_closing",
                schema: "tenancy",
                table: "bill_refunds",
                columns: new[] { "tenant_id", "branch_id", "day_closing_id" });

            migrationBuilder.CreateIndex(
                name: "ix_bill_refunds_tenant_idempotency_key",
                schema: "tenancy",
                table: "bill_refunds",
                columns: new[] { "tenant_id", "idempotency_key" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_bills_day_closing_id",
                schema: "tenancy",
                table: "bills",
                column: "day_closing_id");

            migrationBuilder.CreateIndex(
                name: "IX_bills_tenant_id_branch_id_dining_session_id",
                schema: "tenancy",
                table: "bills",
                columns: new[] { "tenant_id", "branch_id", "dining_session_id" });

            migrationBuilder.CreateIndex(
                name: "ix_bills_day_closing",
                schema: "tenancy",
                table: "bills",
                columns: new[] { "tenant_id", "branch_id", "day_closing_id" });

            migrationBuilder.CreateIndex(
                name: "ix_bills_tenant_session",
                schema: "tenancy",
                table: "bills",
                columns: new[] { "tenant_id", "dining_session_id" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ix_day_closings_branch_sequence",
                schema: "tenancy",
                table: "day_closings",
                columns: new[] { "tenant_id", "branch_id", "sequence_number" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ix_day_closings_tenant_idempotency_key",
                schema: "tenancy",
                table: "day_closings",
                columns: new[] { "tenant_id", "idempotency_key" },
                unique: true);

            migrationBuilder.Sql(@"
                ALTER TABLE tenancy.bills ENABLE ROW LEVEL SECURITY;
                ALTER TABLE tenancy.bills FORCE ROW LEVEL SECURITY;
                DROP POLICY IF EXISTS bills_isolation_policy ON tenancy.bills;
                CREATE POLICY bills_isolation_policy ON tenancy.bills
                    FOR ALL
                    USING (tenant_id = tenancy.get_current_tenant_id())
                    WITH CHECK (tenant_id = tenancy.get_current_tenant_id());

                ALTER TABLE tenancy.bill_payments ENABLE ROW LEVEL SECURITY;
                ALTER TABLE tenancy.bill_payments FORCE ROW LEVEL SECURITY;
                DROP POLICY IF EXISTS bill_payments_isolation_policy ON tenancy.bill_payments;
                CREATE POLICY bill_payments_isolation_policy ON tenancy.bill_payments
                    FOR ALL
                    USING (tenant_id = tenancy.get_current_tenant_id())
                    WITH CHECK (tenant_id = tenancy.get_current_tenant_id());

                ALTER TABLE tenancy.bill_payment_items ENABLE ROW LEVEL SECURITY;
                ALTER TABLE tenancy.bill_payment_items FORCE ROW LEVEL SECURITY;
                DROP POLICY IF EXISTS bill_payment_items_isolation_policy ON tenancy.bill_payment_items;
                CREATE POLICY bill_payment_items_isolation_policy ON tenancy.bill_payment_items
                    FOR ALL
                    USING (tenant_id = tenancy.get_current_tenant_id())
                    WITH CHECK (tenant_id = tenancy.get_current_tenant_id());

                ALTER TABLE tenancy.bill_refunds ENABLE ROW LEVEL SECURITY;
                ALTER TABLE tenancy.bill_refunds FORCE ROW LEVEL SECURITY;
                DROP POLICY IF EXISTS bill_refunds_isolation_policy ON tenancy.bill_refunds;
                CREATE POLICY bill_refunds_isolation_policy ON tenancy.bill_refunds
                    FOR ALL
                    USING (tenant_id = tenancy.get_current_tenant_id())
                    WITH CHECK (tenant_id = tenancy.get_current_tenant_id());

                ALTER TABLE tenancy.day_closings ENABLE ROW LEVEL SECURITY;
                ALTER TABLE tenancy.day_closings FORCE ROW LEVEL SECURITY;
                DROP POLICY IF EXISTS day_closings_isolation_policy ON tenancy.day_closings;
                CREATE POLICY day_closings_isolation_policy ON tenancy.day_closings
                    FOR ALL
                    USING (tenant_id = tenancy.get_current_tenant_id())
                    WITH CHECK (tenant_id = tenancy.get_current_tenant_id());

                -- Para kayıtları uygulama rolüyle silinemez; ödeme ve iadede yalnızca gün sonu damgası güncellenebilir.
                DO $$
                BEGIN
                    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'restaurant_app_runtime') THEN
                        REVOKE ALL ON tenancy.bills, tenancy.bill_payments, tenancy.bill_payment_items, tenancy.bill_refunds, tenancy.day_closings FROM restaurant_app_runtime;
                        GRANT SELECT, INSERT ON tenancy.bills, tenancy.bill_payments, tenancy.bill_payment_items, tenancy.bill_refunds, tenancy.day_closings TO restaurant_app_runtime;
                        GRANT UPDATE ON tenancy.bills TO restaurant_app_runtime;
                        GRANT UPDATE (day_closing_id) ON tenancy.bill_payments, tenancy.bill_refunds TO restaurant_app_runtime;
                    END IF;
                END $$;
            ");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "bill_payment_items",
                schema: "tenancy");

            migrationBuilder.DropTable(
                name: "bill_refunds",
                schema: "tenancy");

            migrationBuilder.DropTable(
                name: "bill_payments",
                schema: "tenancy");

            migrationBuilder.DropTable(
                name: "bills",
                schema: "tenancy");

            migrationBuilder.DropTable(
                name: "day_closings",
                schema: "tenancy");
        }
    }
}
