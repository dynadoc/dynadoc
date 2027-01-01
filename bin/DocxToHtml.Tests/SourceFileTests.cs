using System.Security.Cryptography;
using DocumentFormat.OpenXml;
using DocumentFormat.OpenXml.Packaging;
using DocumentFormat.OpenXml.Wordprocessing;
using Xunit;

/// <summary>
/// Importing a .docx must never modify the user's file (dynadoc#157): the
/// conversion adds comment markers and accepts tracked changes as it goes.
/// </summary>
public sealed class SourceFileTests : IDisposable
{
  private readonly string _dir = Directory.CreateTempSubdirectory("docx-source-").FullName;

  public void Dispose() => Directory.Delete(_dir, true);

  [Fact]
  public void PlainDocument() => AssertSourceUntouched("Hello", new Paragraph(TextRun("Hello")));

  [Fact]
  public void DocumentWithComment() => AssertSourceUntouched(
    "data-word-comment-id=\"0\"",
    new Paragraph(
      new CommentRangeStart { Id = "0" },
      TextRun("Hello"),
      new CommentRangeEnd { Id = "0" },
      new Run(new CommentReference { Id = "0" })));

  [Fact]
  public void DocumentWithTrackedChanges() => AssertSourceUntouched(
    "200",
    new Paragraph(
      new DeletedRun(new Run(new DeletedText("100"))) { Id = "1", Author = "Ada" },
      new InsertedRun(TextRun("200")) { Id = "2", Author = "Ada" }));

  private void AssertSourceUntouched(string expectedInHtml, Paragraph paragraph)
  {
    var source = Path.Combine(_dir, "source.docx");
    WriteDocx(source, paragraph);
    var before = Hash(source);

    var html = DynadocConverterApp.ConvertToHtml(source, Path.Combine(_dir, "out"));

    Assert.Contains(expectedInHtml, File.ReadAllText(html.FullName));
    Assert.Equal(before, Hash(source));
  }

  private static Run TextRun(string text) => new(new Text(text));

  private static string Hash(string path) => Convert.ToHexString(SHA256.HashData(File.ReadAllBytes(path)));

  private static void WriteDocx(string path, Paragraph paragraph)
  {
    using var doc = WordprocessingDocument.Create(path, WordprocessingDocumentType.Document);
    var main = doc.AddMainDocumentPart();
    main.Document = new Document(new Body(paragraph));
    // The converter reads these parts without checking that they exist.
    main.AddNewPart<StyleDefinitionsPart>().Styles = new Styles();
    main.AddNewPart<DocumentSettingsPart>().Settings = new Settings();
    main.AddNewPart<FontTablePart>().Fonts = new Fonts();
    main.AddNewPart<WordprocessingCommentsPart>().Comments = new Comments(
      new Comment(new Paragraph(TextRun("Check this"))) { Id = "0", Author = "Ada" });
  }
}
