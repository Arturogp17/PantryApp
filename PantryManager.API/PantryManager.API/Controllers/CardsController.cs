using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using PantryManager.API.Data;
using PantryManager.API.Models;
using System.Text.RegularExpressions;

namespace PantryManager.API.Controllers
{
    // Tarjetas compartidas: las dos personas ven y editan las mismas.
    [Authorize]
    [ApiController]
    [Route("api/[controller]")]
    public class CardsController : ControllerBase
    {
        private static readonly Regex ColorPattern = new Regex("^#[0-9A-Fa-f]{6}$");
        private static readonly Regex Last4Pattern = new Regex("^[0-9]{4}$");

        private readonly PantryContext _context;

        public CardsController(PantryContext context)
        {
            _context = context;
        }

        [HttpGet]
        public async Task<ActionResult<List<CardDto>>> GetCards()
        {
            var cards = await _context.Cards.OrderByDescending(c => c.IsActive).ThenBy(c => c.Name).ToListAsync();

            // Una sola consulta agrupada para las tarjetas de vales con saldo capturado.
            var spent = new Dictionary<int, decimal>();
            var voucherIds = cards.Where(c => c.Kind == "voucher" && c.BalanceAsOf != null).Select(c => c.Id).ToList();
            if (voucherIds.Count > 0)
            {
                // Solo desde la fecha de saldo más antigua; el corte exacto por tarjeta se hace en memoria.
                var since = cards.Where(c => voucherIds.Contains(c.Id)).Min(c => c.BalanceAsOf!.Value);
                var expenses = await _context.Expenses
                    .Where(e => e.CardId != null && voucherIds.Contains(e.CardId.Value) && e.Date >= since)
                    .Select(e => new { CardId = e.CardId!.Value, e.Date, e.Amount, e.CreatedAt })
                    .ToListAsync();
                foreach (var c in cards.Where(c => voucherIds.Contains(c.Id)))
                {
                    spent[c.Id] = expenses.Where(e => e.CardId == c.Id && CountsAfter(c, e.Date, e.CreatedAt)).Sum(e => e.Amount);
                }
            }

            return cards.Select(c => ToDto(c, spent.TryGetValue(c.Id, out var s) ? s : null)).ToList();
        }

        // PUT api/cards/{id}/balance: el saldo de vales se captura a mano con la fecha a la que corresponde.
        [HttpPut("{id:int}/balance")]
        public async Task<ActionResult<CardDto>> SetBalance(int id, [FromBody] CardBalanceRequest request)
        {
            var card = await _context.Cards.FindAsync(id);
            if (card == null) return NotFound();

            if (card.Kind != "voucher") return BadRequest(new { Message = "El saldo solo se captura en tarjetas de vales" });
            if (request.Balance < 0 || request.Balance > 99999999) return BadRequest(new { Message = "El saldo debe estar entre 0 y 99,999,999" });
            if (request.AsOf == default) return BadRequest(new { Message = "Indica la fecha del saldo" });
            // Un día de margen por la zona horaria del cliente.
            if (request.AsOf > DateOnly.FromDateTime(DateTime.UtcNow).AddDays(1)) return BadRequest(new { Message = "La fecha no puede ser futura" });

            card.Balance = Math.Round(request.Balance, 2, MidpointRounding.AwayFromZero);
            card.BalanceAsOf = request.AsOf;
            card.BalanceUpdatedAt = DateTime.UtcNow;
            await _context.SaveChangesAsync();
            return Ok(await ToDtoAsync(card));
        }

        [HttpPost]
        public async Task<ActionResult<CardDto>> Create([FromBody] CardRequest request)
        {
            var card = new Card();
            var error = Apply(card, request);
            if (error != null) return BadRequest(new { Message = error });

            _context.Cards.Add(card);
            await _context.SaveChangesAsync();
            return Ok(await ToDtoAsync(card));
        }

        [HttpPut("{id:int}")]
        public async Task<ActionResult<CardDto>> Update(int id, [FromBody] CardRequest request)
        {
            var card = await _context.Cards.FindAsync(id);
            if (card == null) return NotFound();

            var error = Apply(card, request);
            if (error != null) return BadRequest(new { Message = error });

            await _context.SaveChangesAsync();
            return Ok(await ToDtoAsync(card));
        }

        [HttpDelete("{id:int}")]
        public async Task<IActionResult> Delete(int id)
        {
            var card = await _context.Cards.FindAsync(id);
            if (card == null) return NotFound();

            if (await _context.Expenses.AnyAsync(e => e.CardId == id)
                || await _context.InstallmentPlans.AnyAsync(p => p.CardId == id)
                || await _context.RecurringCharges.AnyAsync(c => c.CardId == id)
                || await _context.CardStatements.AnyAsync(s => s.CardId == id)
                || await _context.CardPayments.AnyAsync(p => p.CardId == id)
                || await _context.IncomeSources.AnyAsync(s => s.CardId == id))
            {
                return Conflict(new { Message = "La tarjeta tiene gastos, meses sin intereses, cargos recurrentes, pagos o ingresos. Desactívala en lugar de borrarla." });
            }

            _context.Cards.Remove(card);
            await _context.SaveChangesAsync();
            return NoContent();
        }

        private static string? Apply(Card card, CardRequest request)
        {
            var name = request.Name?.Trim() ?? "";
            if (name.Length == 0 || name.Length > 80) return "El nombre es obligatorio (máximo 80 caracteres)";

            var bank = request.Bank?.Trim() ?? "";
            if (bank.Length > 40) return "El banco es demasiado largo";

            var kind = request.Kind ?? "credit";
            if (kind != "credit" && kind != "debit" && kind != "voucher") return "El tipo debe ser crédito, débito o vales";

            var last4 = string.IsNullOrWhiteSpace(request.Last4) ? null : request.Last4.Trim();
            if (last4 != null && !Last4Pattern.IsMatch(last4)) return "Los últimos 4 dígitos deben ser 4 números";

            var color = request.Color ?? "#3A7CA5";
            if (!ColorPattern.IsMatch(color)) return "El color no es válido";

            if (request.CutoffDay is < 1 or > 31 || request.DueDay is < 1 or > 31) return "El día debe estar entre 1 y 31";
            if (request.AnnualRate < 0 || request.AnnualRate > 500) return "La tasa anual debe estar entre 0 y 500";

            card.Name = name;
            card.Bank = bank;
            card.Kind = kind;
            card.Last4 = last4;
            card.Color = color;
            card.CutoffDay = kind == "credit" ? request.CutoffDay : null;
            card.DueDay = kind == "credit" ? request.DueDay : null;
            card.AnnualRate = kind == "credit" ? RoundRateOrNull(request.AnnualRate) : null;
            card.IsActive = request.IsActive;
            // El saldo no viene en la solicitud (no se borra al editar), pero solo aplica a vales.
            if (kind != "voucher")
            {
                card.Balance = null;
                card.BalanceAsOf = null;
                card.BalanceUpdatedAt = null;
            }
            return null;
        }

        // Una compra cuenta contra el saldo si es posterior a su fecha, o del mismo día pero registrada después de capturarlo.
        private static bool CountsAfter(Card c, DateOnly date, DateTime createdAt) =>
            date > c.BalanceAsOf!.Value || (date == c.BalanceAsOf.Value && c.BalanceUpdatedAt.HasValue && createdAt > c.BalanceUpdatedAt.Value);

        private static decimal? RoundRateOrNull(decimal? rate) => rate.HasValue ? Math.Round(rate.Value, 4, MidpointRounding.AwayFromZero) : null;

        private async Task<CardDto> ToDtoAsync(Card c)
        {
            decimal? spent = null;
            if (c.Kind == "voucher" && c.BalanceAsOf != null)
            {
                var since = c.BalanceAsOf.Value;
                var setAt = c.BalanceUpdatedAt ?? DateTime.MaxValue;
                spent = await _context.Expenses
                    .Where(e => e.CardId == c.Id && (e.Date > since || (e.Date == since && e.CreatedAt > setAt)))
                    .SumAsync(e => (decimal?)e.Amount) ?? 0m;
            }
            return ToDto(c, spent);
        }

        private static CardDto ToDto(Card c, decimal? spentSinceBalance) => new CardDto
        {
            Id = c.Id,
            Name = c.Name,
            Bank = c.Bank,
            Kind = c.Kind,
            Last4 = c.Last4,
            Color = c.Color,
            CutoffDay = c.CutoffDay,
            DueDay = c.DueDay,
            AnnualRate = c.AnnualRate,
            IsActive = c.IsActive,
            Balance = c.Balance,
            BalanceAsOf = c.BalanceAsOf,
            SpentSinceBalance = spentSinceBalance
        };
    }
}
