using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace RestaurantOrder.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddStaffDirectoryAndReporting : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "display_name",
                schema: "iam",
                table: "memberships",
                type: "character varying(80)",
                maxLength: 80,
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "ix_bills_finalized",
                schema: "tenancy",
                table: "bills",
                columns: new[] { "tenant_id", "branch_id", "finalized_at_utc" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "ix_bills_finalized",
                schema: "tenancy",
                table: "bills");

            migrationBuilder.DropColumn(
                name: "display_name",
                schema: "iam",
                table: "memberships");
        }
    }
}
