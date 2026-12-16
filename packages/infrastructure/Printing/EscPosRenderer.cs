using System.Globalization;
using System.Text;
using RestaurantOrder.Domain.Printing;

namespace RestaurantOrder.Infrastructure.Printing;

/// <summary>
/// Fişi ESC/POS baytlarına çevirir. Metindeki denetim karakterleri atılır: ürün adı veya müşteri notu yazıcıya
/// komut gönderemez.
/// </summary>
public static class EscPosRenderer
{
    private static readonly byte[] Initialize = [0x1B, 0x40];
    private static readonly byte[] FeedAndCut = [0x1D, 0x56, 0x41, 0x03];

    // Üretim imajı kültür verisi içermez (invariant kip); biçim ve harf eşlemesi bu yüzden açıkça tanımlıdır.
    private static readonly NumberFormatInfo Turkish = new() { NumberDecimalSeparator = ",", NumberGroupSeparator = "." };
    private const string Accented = "çÇğĞıİöÖşŞüÜâÂîÎûÛéÉèÈêÊáÁàÀäÄíÍóÓôÔúÚñÑß";
    private const string Plain = "cCgGiIoOsSuUaAiIuUeEeEeEaAaAaAiIoOoOuUnNs";

    static EscPosRenderer() => Encoding.RegisterProvider(CodePagesEncodingProvider.Instance);

    public static byte[] Render(PrintDocument document, int columns, PrinterCodePage codePage)
    {
        var (table, encoding) = codePage switch
        {
            PrinterCodePage.Pc857 => ((byte)13, Encoding.GetEncoding(857, new EncoderReplacementFallback("?"), DecoderFallback.ReplacementFallback)),
            PrinterCodePage.Windows1254 => ((byte)48, Encoding.GetEncoding(1254, new EncoderReplacementFallback("?"), DecoderFallback.ReplacementFallback)),
            _ => ((byte)0, Encoding.GetEncoding("us-ascii", new EncoderReplacementFallback("?"), DecoderFallback.ReplacementFallback))
        };

        using var output = new MemoryStream();
        output.Write(Initialize);
        output.Write([0x1B, 0x74, table]);
        foreach (var line in document.Lines)
        {
            output.Write([0x1B, 0x61, (byte)(line.Center ? 1 : 0)]);
            output.Write([0x1B, 0x45, (byte)(line.Bold ? 1 : 0)]);
            output.Write([0x1D, 0x21, (byte)(line.Large ? 0x11 : 0x00)]);
            var width = line.Large ? columns / 2 : columns;
            foreach (var row in Layout(line, width, codePage == PrinterCodePage.Ascii))
            {
                output.Write(encoding.GetBytes(row));
                output.WriteByte((byte)'\n');
            }
        }

        output.Write(FeedAndCut);
        return output.ToArray();
    }

    /// <summary>Para tutarı. Termal karakter tablolarında ₺ simgesi bulunmadığı için para birimi koduyla yazılır.</summary>
    public static string Money(long minorUnits, string currency) =>
        (minorUnits / 100m).ToString("N2", Turkish) + " " + (currency == "TRY" ? "TL" : currency);

    private static IEnumerable<string> Layout(PrintLine line, int width, bool ascii)
    {
        if (line.Rule) return [new string('-', width)];

        var text = Clean(line.Text, ascii);
        if (line.Right is null) return Wrap(text, width);

        var right = Clean(line.Right, ascii);
        var rows = Wrap(text, Math.Max(8, width - right.Length - 1)).ToList();
        rows[^1] = rows[^1].PadRight(Math.Max(rows[^1].Length + 1, width - right.Length)) + right;
        return rows;
    }

    private static IEnumerable<string> Wrap(string text, int width)
    {
        // Baştaki boşluk (değiştirici ve not girintisi) devam satırlarında da korunur.
        var indent = text[..(text.Length - text.TrimStart().Length)];
        var row = new StringBuilder(indent);
        var rows = new List<string>();
        foreach (var word in text.Split(' ', StringSplitOptions.RemoveEmptyEntries))
        {
            var rest = word;
            var hasText = row.Length > indent.Length;
            if (hasText && row.Length + 1 + rest.Length > width)
            {
                rows.Add(row.ToString());
                row.Clear().Append(indent);
                hasText = false;
            }

            if (hasText) row.Append(' ');
            while (row.Length + rest.Length > width)
            {
                var take = width - row.Length;
                rows.Add(row.Append(rest.AsSpan(0, take)).ToString());
                rest = rest[take..];
                row.Clear().Append(indent);
            }

            row.Append(rest);
        }

        rows.Add(row.ToString());
        return rows;
    }

    private static string Clean(string text, bool ascii)
    {
        var result = new StringBuilder(text.Length);
        foreach (var c in text)
        {
            if (c is '\n' or '\r' or '\t') result.Append(' ');
            else if (!char.IsControl(c)) result.Append(ascii ? Simplify(c) : c == '₺' ? "TL" : c.ToString());
        }

        return result.ToString();
    }

    private static string Simplify(char c)
    {
        if (c == '₺') return "TL";
        if (c < 128) return c.ToString();
        var index = Accented.IndexOf(c);
        return index < 0 ? "?" : Plain[index].ToString();
    }
}
