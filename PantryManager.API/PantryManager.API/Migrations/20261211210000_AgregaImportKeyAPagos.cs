using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace PantryManager.API.Migrations
{
    /// <inheritdoc />
    public partial class AgregaImportKeyAPagos : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "ImportKey",
                table: "CardPayments",
                type: "nvarchar(120)",
                maxLength: 120,
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_CardPayments_CardId_ImportKey",
                table: "CardPayments",
                columns: new[] { "CardId", "ImportKey" },
                unique: true,
                filter: "[ImportKey] IS NOT NULL");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_CardPayments_CardId_ImportKey",
                table: "CardPayments");

            migrationBuilder.DropColumn(
                name: "ImportKey",
                table: "CardPayments");
        }
    }
}
