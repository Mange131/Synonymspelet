# Gemensam spelräknare

- Separat Firebase-projekt `synonymspelet`, Spark (gratis), Cloud Firestore Standard, `europe-north2` (Stockholm). Ingen Analytics, Gemini, Hosting eller betalplan.
- GitHub Pages är fortfarande spelets värd. Spelaren kan frivilligt välja Dela anonym spelräkning under Inställningar → Om spelet. Ingen överföring före aktivt val, och inga historiska spel skickas.
- Ett avslutat spel skapar exakt ett dokument i `completedGames`. Dokument-id är spelets slumpmässiga UUID; enda fältet är `completed: true`. Inga lagnamn, resultat, ordlistor eller enhets-id skickas. Molntjänsten kan ha sedvanliga tekniska driftloggar.
- `firestore.rules` tillåter enbart skapande av den typen av dokument; läsning, ändring och borttagning från spelklient är förbjudna. En skrivning med `exists:false` är atomisk; ALREADY_EXISTS räknas som levererad utan dubbelräkning. Offlinekö skickas när nätet återkommer eller appen öppnas igen. Avstängning rensar oskickade markeringar.
- Ägaren kan i Firebase-konsolen kontrollera antalet dokument i samlingen; totalsiffran visas inte i spelet. Antalet är en uppskattning av frivilligt rapporterade avslutade spel, inte antal unika personer. En avsiktlig extern aktör kan försöka skapa falska markeringar; Spark-projektets kvot förhindrar oväntade debiteringar.
- Ändra inte reglerna till offentlig läsning eller andra fria skrivningar. Inga administrativa nycklar eller kontouppgifter behövs i klienten.
- 31 december: riktiga commit-anrop testade. Tillåten markering 200, samma id 409 ALREADY_EXISTS, extra fält och obehörig läsning 403. CORS från GitHub Pages verifierad. Testdokumentet raderat via ägarens konsol, samlingen därefter tom.
