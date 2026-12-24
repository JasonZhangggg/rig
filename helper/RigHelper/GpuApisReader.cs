// Stands in for the graphics card's own reader until the two are joined: one unit per PCI graphics chip, with only what
// GpuApis.cs answers. Drop this file, and its line in PartFacts.Readers, once the card's reader calls GpuApis.Fill.

namespace Rig.Helper;

static class GpuApisReader
{
    public static IEnumerable<FactSheet> Read(Sensors hw, string? owner)
    {
        foreach (var card in GpuApis.Displays())
        {
            var sheet = new FactSheet("gpu", card.Pnp, card.Name);
            GpuApis.Fill(sheet, card.Pnp, null);
            yield return sheet;
        }
    }
}
