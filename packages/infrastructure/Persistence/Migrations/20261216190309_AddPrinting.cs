using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace RestaurantOrder.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddPrinting : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "print_bridges",
                schema: "tenancy",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    tenant_id = table.Column<Guid>(type: "uuid", nullable: false),
                    branch_id = table.Column<Guid>(type: "uuid", nullable: false),
                    name = table.Column<string>(type: "character varying(60)", maxLength: 60, nullable: false),
                    secret_hash = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    created_at_utc = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    last_seen_at_utc = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    revoked_at_utc = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_print_bridges", x => x.id);
                    table.ForeignKey(
                        name: "fk_print_bridges_branch",
                        columns: x => new { x.tenant_id, x.branch_id },
                        principalSchema: "tenancy",
                        principalTable: "branches",
                        principalColumns: new[] { "tenant_id", "id" },
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "printers",
                schema: "tenancy",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    tenant_id = table.Column<Guid>(type: "uuid", nullable: false),
                    branch_id = table.Column<Guid>(type: "uuid", nullable: false),
                    name = table.Column<string>(type: "character varying(60)", maxLength: 60, nullable: false),
                    host = table.Column<string>(type: "character varying(15)", maxLength: 15, nullable: false),
                    port = table.Column<int>(type: "integer", nullable: false),
                    columns = table.Column<int>(type: "integer", nullable: false),
                    code_page = table.Column<int>(type: "integer", nullable: false),
                    station_ids = table.Column<string>(type: "jsonb", nullable: false),
                    prints_unassigned = table.Column<bool>(type: "boolean", nullable: false),
                    prints_bills = table.Column<bool>(type: "boolean", nullable: false),
                    backup_printer_id = table.Column<Guid>(type: "uuid", nullable: true),
                    is_active = table.Column<bool>(type: "boolean", nullable: false),
                    concurrency_token = table.Column<Guid>(type: "uuid", nullable: false),
                    created_at_utc = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    updated_at_utc = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_printers", x => x.id);
                    table.UniqueConstraint("AK_printers_tenant_id_branch_id_id", x => new { x.tenant_id, x.branch_id, x.id });
                    table.CheckConstraint("ck_printers_backup", "backup_printer_id IS NULL OR backup_printer_id <> id");
                    table.CheckConstraint("ck_printers_code_page", "code_page IN (1, 2, 3)");
                    table.CheckConstraint("ck_printers_columns", "columns BETWEEN 24 AND 64");
                    table.CheckConstraint("ck_printers_port", "port BETWEEN 1024 AND 65535");
                    table.ForeignKey(
                        name: "fk_printers_backup",
                        column: x => x.backup_printer_id,
                        principalSchema: "tenancy",
                        principalTable: "printers",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_printers_branch",
                        columns: x => new { x.tenant_id, x.branch_id },
                        principalSchema: "tenancy",
                        principalTable: "branches",
                        principalColumns: new[] { "tenant_id", "id" },
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "print_jobs",
                schema: "tenancy",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    tenant_id = table.Column<Guid>(type: "uuid", nullable: false),
                    branch_id = table.Column<Guid>(type: "uuid", nullable: false),
                    printer_id = table.Column<Guid>(type: "uuid", nullable: false),
                    kind = table.Column<int>(type: "integer", nullable: false),
                    source_id = table.Column<Guid>(type: "uuid", nullable: false),
                    title = table.Column<string>(type: "character varying(160)", maxLength: 160, nullable: false),
                    document = table.Column<string>(type: "jsonb", nullable: false),
                    status = table.Column<int>(type: "integer", nullable: false),
                    attempt_count = table.Column<int>(type: "integer", nullable: false),
                    next_attempt_at_utc = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    lease_id = table.Column<Guid>(type: "uuid", nullable: true),
                    lease_expires_at_utc = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    last_error = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: true),
                    failed_over_from_printer_id = table.Column<Guid>(type: "uuid", nullable: true),
                    reprint_of_job_id = table.Column<Guid>(type: "uuid", nullable: true),
                    requested_by_user_id = table.Column<Guid>(type: "uuid", nullable: true),
                    idempotency_key = table.Column<string>(type: "character varying(160)", maxLength: 160, nullable: false),
                    created_at_utc = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    completed_at_utc = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    resolved_at_utc = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_print_jobs", x => x.id);
                    table.CheckConstraint("ck_print_jobs_kind", "kind IN (1, 2, 3, 4)");
                    table.CheckConstraint("ck_print_jobs_lease", "(status = 2) = (lease_expires_at_utc IS NOT NULL) AND (status <> 2 OR lease_id IS NOT NULL)");
                    table.CheckConstraint("ck_print_jobs_status", "status IN (1, 2, 3, 4, 5, 6)");
                    table.ForeignKey(
                        name: "fk_print_jobs_printer",
                        columns: x => new { x.tenant_id, x.branch_id, x.printer_id },
                        principalSchema: "tenancy",
                        principalTable: "printers",
                        principalColumns: new[] { "tenant_id", "branch_id", "id" },
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "IX_print_bridges_tenant_id_branch_id",
                schema: "tenancy",
                table: "print_bridges",
                columns: new[] { "tenant_id", "branch_id" });

            migrationBuilder.CreateIndex(
                name: "IX_print_jobs_tenant_id_branch_id_printer_id",
                schema: "tenancy",
                table: "print_jobs",
                columns: new[] { "tenant_id", "branch_id", "printer_id" });

            migrationBuilder.CreateIndex(
                name: "ix_print_jobs_branch_created",
                schema: "tenancy",
                table: "print_jobs",
                columns: new[] { "tenant_id", "branch_id", "created_at_utc" });

            migrationBuilder.CreateIndex(
                name: "ix_print_jobs_open",
                schema: "tenancy",
                table: "print_jobs",
                columns: new[] { "tenant_id", "branch_id", "next_attempt_at_utc" },
                filter: "status IN (1, 2, 3)");

            migrationBuilder.CreateIndex(
                name: "ix_print_jobs_tenant_idempotency_key",
                schema: "tenancy",
                table: "print_jobs",
                columns: new[] { "tenant_id", "idempotency_key" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_printers_backup_printer_id",
                schema: "tenancy",
                table: "printers",
                column: "backup_printer_id");

            migrationBuilder.Sql(@"
                ALTER TABLE tenancy.printers ENABLE ROW LEVEL SECURITY;
                ALTER TABLE tenancy.printers FORCE ROW LEVEL SECURITY;
                DROP POLICY IF EXISTS printers_isolation_policy ON tenancy.printers;
                CREATE POLICY printers_isolation_policy ON tenancy.printers
                    FOR ALL
                    USING (tenant_id = tenancy.get_current_tenant_id())
                    WITH CHECK (tenant_id = tenancy.get_current_tenant_id());

                ALTER TABLE tenancy.print_bridges ENABLE ROW LEVEL SECURITY;
                ALTER TABLE tenancy.print_bridges FORCE ROW LEVEL SECURITY;
                DROP POLICY IF EXISTS print_bridges_isolation_policy ON tenancy.print_bridges;
                CREATE POLICY print_bridges_isolation_policy ON tenancy.print_bridges
                    FOR ALL
                    USING (tenant_id = tenancy.get_current_tenant_id())
                    WITH CHECK (tenant_id = tenancy.get_current_tenant_id());

                ALTER TABLE tenancy.print_jobs ENABLE ROW LEVEL SECURITY;
                ALTER TABLE tenancy.print_jobs FORCE ROW LEVEL SECURITY;
                DROP POLICY IF EXISTS print_jobs_isolation_policy ON tenancy.print_jobs;
                CREATE POLICY print_jobs_isolation_policy ON tenancy.print_jobs
                    FOR ALL
                    USING (tenant_id = tenancy.get_current_tenant_id())
                    WITH CHECK (tenant_id = tenancy.get_current_tenant_id());

                DO $$
                BEGIN
                    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'restaurant_app_runtime') THEN
                        REVOKE ALL ON tenancy.printers, tenancy.print_bridges, tenancy.print_jobs FROM restaurant_app_runtime;
                        GRANT SELECT, INSERT, UPDATE ON tenancy.printers, tenancy.print_bridges, tenancy.print_jobs TO restaurant_app_runtime;
                    END IF;
                END $$;
            ");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "print_bridges",
                schema: "tenancy");

            migrationBuilder.DropTable(
                name: "print_jobs",
                schema: "tenancy");

            migrationBuilder.DropTable(
                name: "printers",
                schema: "tenancy");
        }
    }
}
