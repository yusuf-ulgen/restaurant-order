using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace RestaurantOrder.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddStationTickets : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "station_tickets",
                schema: "tenancy",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    tenant_id = table.Column<Guid>(type: "uuid", nullable: false),
                    branch_id = table.Column<Guid>(type: "uuid", nullable: false),
                    order_id = table.Column<Guid>(type: "uuid", nullable: false),
                    preparation_station_id = table.Column<Guid>(type: "uuid", nullable: true),
                    queue = table.Column<int>(type: "integer", nullable: false),
                    status = table.Column<int>(type: "integer", nullable: false),
                    recall_count = table.Column<int>(type: "integer", nullable: false),
                    concurrency_token = table.Column<Guid>(type: "uuid", nullable: false),
                    created_at_utc = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    acknowledged_at_utc = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    ready_at_utc = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    completed_at_utc = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    last_recalled_at_utc = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    updated_at_utc = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_station_tickets", x => x.id);
                    table.CheckConstraint("ck_station_tickets_queue", "queue IN (1, 2)");
                    table.CheckConstraint("ck_station_tickets_recall_count", "recall_count >= 0");
                    table.CheckConstraint("ck_station_tickets_status", "status IN (1, 2, 3, 4, 5)");
                    table.ForeignKey(
                        name: "fk_station_tickets_branch",
                        columns: x => new { x.tenant_id, x.branch_id },
                        principalSchema: "tenancy",
                        principalTable: "branches",
                        principalColumns: new[] { "tenant_id", "id" },
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_station_tickets_order",
                        column: x => x.order_id,
                        principalSchema: "tenancy",
                        principalTable: "orders",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "fk_station_tickets_preparation_station",
                        columns: x => new { x.tenant_id, x.branch_id, x.preparation_station_id },
                        principalSchema: "tenancy",
                        principalTable: "preparation_stations",
                        principalColumns: new[] { "tenant_id", "branch_id", "id" },
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "IX_station_tickets_order_id",
                schema: "tenancy",
                table: "station_tickets",
                column: "order_id");

            migrationBuilder.CreateIndex(
                name: "IX_station_tickets_tenant_id_branch_id_preparation_station_id",
                schema: "tenancy",
                table: "station_tickets",
                columns: new[] { "tenant_id", "branch_id", "preparation_station_id" });

            migrationBuilder.CreateIndex(
                name: "ix_station_tickets_board",
                schema: "tenancy",
                table: "station_tickets",
                columns: new[] { "tenant_id", "branch_id", "queue", "status", "created_at_utc" });

            migrationBuilder.CreateIndex(
                name: "ix_station_tickets_tenant_order_station",
                schema: "tenancy",
                table: "station_tickets",
                columns: new[] { "tenant_id", "order_id", "preparation_station_id" },
                unique: true)
                .Annotation("Npgsql:NullsDistinct", false);

            migrationBuilder.Sql(@"
                ALTER TABLE tenancy.station_tickets ENABLE ROW LEVEL SECURITY;
                ALTER TABLE tenancy.station_tickets FORCE ROW LEVEL SECURITY;

                DROP POLICY IF EXISTS station_tickets_isolation_policy ON tenancy.station_tickets;
                CREATE POLICY station_tickets_isolation_policy ON tenancy.station_tickets
                    FOR ALL
                    USING (tenant_id = tenancy.get_current_tenant_id())
                    WITH CHECK (tenant_id = tenancy.get_current_tenant_id());

                DO $$
                BEGIN
                    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'restaurant_app_runtime') THEN
                        GRANT SELECT, INSERT, UPDATE, DELETE ON tenancy.station_tickets TO restaurant_app_runtime;
                    END IF;
                END $$;

                -- Fiş tablosundan önce verilmiş ve servisi bitmemiş siparişlerin fişleri geriye dönük oluşturulur.
                -- Tekrar çalıştırılabilir: Blue/Green geçişinde eski yuvanın açtığı siparişler için yinelenebilir.
                INSERT INTO tenancy.station_tickets
                    (id, tenant_id, branch_id, order_id, preparation_station_id, queue, status, recall_count,
                     concurrency_token, created_at_utc, acknowledged_at_utc, ready_at_utc)
                SELECT gen_random_uuid(), o.tenant_id, o.branch_id, o.id, ps.id,
                       CASE WHEN ps.station_type = 2 THEN 2 ELSE 1 END,
                       CASE WHEN bool_and(oi.status IN (4, 5)) THEN 3 WHEN bool_and(oi.status <= 2) THEN 1 ELSE 2 END,
                       0, gen_random_uuid(), o.created_at_utc,
                       CASE WHEN bool_and(oi.status <= 2) THEN NULL ELSE COALESCE(o.updated_at_utc, o.created_at_utc) END,
                       CASE WHEN bool_and(oi.status IN (4, 5)) THEN COALESCE(o.updated_at_utc, o.created_at_utc) END
                FROM tenancy.orders o
                JOIN tenancy.order_items oi ON oi.order_id = o.id AND oi.status <> 6
                LEFT JOIN tenancy.preparation_stations ps
                       ON ps.tenant_id = o.tenant_id AND ps.branch_id = o.branch_id AND ps.id = oi.preparation_station_id
                WHERE o.status IN (2, 3, 4)
                GROUP BY o.id, ps.id, ps.station_type
                HAVING NOT bool_and(oi.status = 5)
                ON CONFLICT DO NOTHING;
            ");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("DROP POLICY IF EXISTS station_tickets_isolation_policy ON tenancy.station_tickets;");

            migrationBuilder.DropTable(
                name: "station_tickets",
                schema: "tenancy");
        }
    }
}
