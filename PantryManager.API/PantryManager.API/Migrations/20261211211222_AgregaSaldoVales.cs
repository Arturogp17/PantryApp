using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace PantryManager.API.Migrations
{
    /// <inheritdoc />
    public partial class AgregaSaldoVales : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<decimal>(
                name: "Balance",
                table: "Cards",
                type: "decimal(18,2)",
                precision: 18,
                scale: 2,
                nullable: true);

            migrationBuilder.AddColumn<DateOnly>(
                name: "BalanceAsOf",
                table: "Cards",
                type: "date",
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "BalanceUpdatedAt",
                table: "Cards",
                type: "datetime2",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "Balance",
                table: "Cards");

            migrationBuilder.DropColumn(
                name: "BalanceAsOf",
                table: "Cards");

            migrationBuilder.DropColumn(
                name: "BalanceUpdatedAt",
                table: "Cards");
        }
    }
}
