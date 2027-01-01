using DocumentFormat.OpenXml;
using DocumentFormat.OpenXml.Packaging;
using DocumentFormat.OpenXml.Wordprocessing;
using Xunit;

/// <summary>
/// Only the text is required in a .docx. Some programs leave out the styles, the
/// settings or the fonts, and the converter used to stop on such files.
/// </summary>
public sealed class MissingPartsTests : IDisposable
{
  private readonly string _dir = Directory.CreateTempSubdirectory("docx-parts-").FullName;

  public void Dispose() => Directory.Delete(_dir, true);

  [Theory]
  [InlineData(false, false, false)]
  [InlineData(false, true, true)]
  [InlineData(true, false, true)]
  [InlineData(true, true, false)]
  public void DocumentIsConverted(bool styles, bool settings, bool fonts)
  {
    var source = Path.Combine(_dir, "source.docx");
    using (var doc = WordprocessingDocument.Create(source, WordprocessingDocumentType.Document))
    {
      var main = doc.AddMainDocumentPart();
      main.Document = new Document(new Body(
        new Paragraph(new Run(new Text("Hello"))),
        new Table(new TableRow(new TableCell(new Paragraph(new Run(new Text("cell"))))))));
      if (styles) main.AddNewPart<StyleDefinitionsPart>().Styles = new Styles();
      if (settings) main.AddNewPart<DocumentSettingsPart>().Settings = new Settings();
      if (fonts) main.AddNewPart<FontTablePart>().Fonts = new Fonts();
    }

    var html = File.ReadAllText(
      DynadocConverterApp.ConvertToHtml(source, Path.Combine(_dir, "out")).FullName);

    Assert.Contains("Hello", html);
    Assert.Contains("cell", html);
  }
}
