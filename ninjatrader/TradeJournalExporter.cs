// TradeJournalExporter – NinjaTrader 8 AddOn for the browser trading journal.
//
// What it does, with no clicks:
//  * every fill on every connected account is appended to
//      Documents\NinjaTrader 8\journal\fills-YYYY-MM-DD.csv
//  * ~90 s after the last fill on an instrument, 1-minute candles for the last 20 hours are written to
//      Documents\NinjaTrader 8\journal\bars-ROOT-YYYY-MM-DD.csv
//  * history: every 5 minutes it scans the folder for trades (its own fills files and NinjaTrader
//    Trade Performance "Trades" exports dropped there) and downloads 1-minute candles for every
//    past trading day that has no bars file yet, or only one written during that day (cut off at the
//    last fill). Today's candles are refreshed on every scan.
//  * every 30 s the cash balance of every account is written to
//      Documents\NinjaTrader 8\journal\accounts.csv  (the journal shows it as "Wartość konta")
//  * ~1.5 s after a fill that opens, adds to or closes a position, every open chart of that instrument
//    (active tab, not minimized) is saved as a PNG to Documents\NinjaTrader 8\journal\zrzuty\
//    and listed in journal\zrzuty.csv; the journal shows it in the trade's details.
//  * window "Zasady przed wejściem" (Control Center → New): the rules, confirmations and no-trade windows from
//    the journal (journal\zasady.tsv, written by the journal) as a checklist to tick before entering.
//    When an order that opens or adds to a position is sent with rules not ticked or inside a no-trade window,
//    the window jumps to the front with a warning (optionally the order is cancelled). At the entry fill,
//    what was ticked goes to journal\checklista.csv and the journal fills in the trade's rules from it.
// The journal (Import → "Połącz folder") reads that folder and imports new trades and candles by itself.
//
// Install: copy this file to Documents\NinjaTrader 8\bin\Custom\AddOns\,
// then New → NinjaScript Editor and press F5 (compile). It starts automatically.

#region Using declarations
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using NinjaTrader.Cbi;
using NinjaTrader.Data;
using NinjaTrader.Gui;
using NinjaTrader.Gui.Chart;
using NinjaTrader.Gui.Tools;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Threading;
using Media = System.Windows.Media;
#endregion

namespace NinjaTrader.NinjaScript.AddOns
{
	public class TradeJournalExporter : AddOnBase
	{
		private static readonly CultureInfo Inv = CultureInfo.InvariantCulture;
		private const string FillsHeader = "journal_fill,account,instrument,side,qty,price,time,executionId,commission";
		private readonly object sync = new object();
		private readonly HashSet<string> seenExecutions = new HashSet<string>();
		private readonly HashSet<Account> subscribed = new HashSet<Account>();
		private readonly Dictionary<string, Timer> barTimers = new Dictionary<string, Timer>();
		private string folder;
		private Timer backfillTimer;
		private Timer balanceTimer;
		private string lastBalances;
		private readonly HashSet<string> backfillRequested = new HashSet<string>();
		private const int MaxBackfillPerScan = 15;
		// chart screenshots at entry fills
		private const string ShotsHeader = "journal_shot,account,instrument,time,kind,file,chart";
		private const int MaxShotsPerFill = 3;
		private readonly Dictionary<string, int> netPosition = new Dictionary<string, int>();
		private readonly Dictionary<string, DateTime> lastShot = new Dictionary<string, DateTime>();
		private static readonly string[] TimeFormats =
		{
			"yyyy-MM-dd HH:mm:ss.fff", "yyyy-MM-dd HH:mm:ss",
			"dd.MM.yyyy h:mm:ss tt", "dd.MM.yyyy HH:mm:ss", "d.M.yyyy h:mm:ss tt", "d.M.yyyy HH:mm:ss",
			"M/d/yyyy h:mm:ss tt", "M/d/yyyy HH:mm:ss", "MM/dd/yyyy h:mm:ss tt", "MM/dd/yyyy HH:mm:ss",
		};

		protected override void OnStateChange()
		{
			if (State == State.SetDefaults)
			{
				Name = "TradeJournalExporter";
				Description = "Zapisuje fille, świece 1m i zrzut wykresu przy wejściu do folderu dla dziennika tradingowego. Pokazuje zasady przed wejściem.";
			}
			else if (State == State.Active)
			{
				EnsureFolder();
				LoadSeenExecutions();
				Account.AccountStatusUpdate += OnAccountStatusUpdate;
				lock (Account.All)
					foreach (Account a in Account.All)
						Subscribe(a);
				backfillTimer = new Timer(_ => Backfill(), null, TimeSpan.FromSeconds(20), TimeSpan.FromMinutes(5));
				balanceTimer = new Timer(_ => WriteBalances(), null, TimeSpan.FromSeconds(10), TimeSpan.FromSeconds(30));
			}
			else if (State == State.Terminated)
			{
				Account.AccountStatusUpdate -= OnAccountStatusUpdate;
				PreEntryWindow w = rulesWindow;
				if (w != null)
					w.Dispatcher.BeginInvoke(new Action(() => w.Close()));
				if (backfillTimer != null)
					backfillTimer.Dispose();
				if (balanceTimer != null)
					balanceTimer.Dispose();
				lock (sync)
				{
					foreach (Account a in subscribed)
					{
						a.ExecutionUpdate -= OnExecutionUpdate;
						a.OrderUpdate -= OnOrderUpdate;
					}
					subscribed.Clear();
					foreach (Timer t in barTimers.Values)
						t.Dispose();
					barTimers.Clear();
				}
			}
		}

		private void OnAccountStatusUpdate(object sender, AccountStatusEventArgs e)
		{
			if (e.Account != null)
				Subscribe(e.Account);
		}

		private void Subscribe(Account account)
		{
			if (account == null || account.Name == "Backtest" || account.Name == "Playback101")
				return;
			lock (sync)
			{
				if (subscribed.Contains(account))
					return;
				subscribed.Add(account);
			}
			SeedPositions(account);
			account.ExecutionUpdate += OnExecutionUpdate;
			account.OrderUpdate += OnOrderUpdate;
			// Catch fills from earlier in this session (e.g. NinjaTrader was restarted after trading).
			try
			{
				lock (account.Executions)
					foreach (Execution ex in account.Executions.ToList())
						WriteFill(ex, false);
			}
			catch (Exception err)
			{
				Log("TradeJournalExporter: " + err.Message, LogLevel.Warning);
			}
		}

		private void OnExecutionUpdate(object sender, ExecutionEventArgs e)
		{
			if (e.Execution != null && WriteFill(e.Execution, true))
				TrackEntry(e.Execution);
		}

		/// <returns>true when the fill was new (not written before)</returns>
		private bool WriteFill(Execution ex, bool scheduleBars)
		{
			if (ex == null || ex.Instrument == null || ex.Quantity <= 0)
				return false;
			string id = ex.ExecutionId ?? (ex.Account.Name + ex.Time.Ticks + ex.Price + ex.Quantity);
			lock (sync)
			{
				if (!seenExecutions.Add(id))
					return false;
				string file = Path.Combine(folder, "fills-" + ex.Time.ToString("yyyy-MM-dd", Inv) + ".csv");
				bool isNew = !File.Exists(file);
				var sb = new StringBuilder();
				if (isNew)
					sb.AppendLine(FillsHeader);
				string side = ex.MarketPosition == MarketPosition.Long ? "buy" : "sell";
				sb.AppendLine(string.Join(",", new[]
				{
					"1",
					Csv(ex.Account.Name),
					Csv(ex.Instrument.FullName),
					side,
					ex.Quantity.ToString(Inv),
					ex.Price.ToString("0.########", Inv),
					ex.Time.ToString("yyyy-MM-dd HH:mm:ss.fff", Inv),
					Csv(id),
					ex.Commission.ToString("0.##", Inv),
				}));
				File.AppendAllText(file, sb.ToString());
			}
			if (scheduleBars)
				ScheduleBars(ex.Instrument);
			return true;
		}

		private static string PositionKey(Account account, Instrument instrument)
		{
			return account.Name + "|" + instrument.FullName;
		}

		// Positions already open when the AddOn starts, so the next fill is not mistaken for an entry.
		private void SeedPositions(Account account)
		{
			try
			{
				List<Position> positions;
				lock (account.Positions)
					positions = account.Positions.ToList();
				lock (sync)
					foreach (Position p in positions)
					{
						if (p == null || p.Instrument == null)
							continue;
						int signed = p.MarketPosition == MarketPosition.Long ? p.Quantity : p.MarketPosition == MarketPosition.Short ? -p.Quantity : 0;
						netPosition[PositionKey(account, p.Instrument)] = signed;
					}
			}
			catch (Exception err)
			{
				Log("TradeJournalExporter pozycje: " + err.Message, LogLevel.Warning);
			}
		}

		// Follows the net position per account and instrument; a fill that opens, adds to or closes it gets a chart screenshot.
		// Partial exits get none; a reversal (long to short in one fill) gets one, as the entry of the new position.
		private void TrackEntry(Execution ex)
		{
			int signed = ex.MarketPosition == MarketPosition.Long ? ex.Quantity : -ex.Quantity;
			string key = PositionKey(ex.Account, ex.Instrument);
			int before, after;
			string kind;
			lock (sync)
			{
				netPosition.TryGetValue(key, out before);
				after = before + signed;
				netPosition[key] = after;
				if (after == 0 && before != 0)
					kind = "exit";
				else if (Math.Abs(after) > Math.Abs(before) && Math.Sign(after) == Math.Sign(signed))
					kind = Math.Sign(before) == Math.Sign(after) ? "add" : "entry";
				else
					return; // partial exit
				// one order filled in parts gives several executions within a moment: one screenshot is enough
				string shotKey = key + (kind == "exit" ? "|exit" : "|in");
				DateTime last;
				if (lastShot.TryGetValue(shotKey, out last) && (DateTime.Now - last).TotalSeconds < 5)
					return;
				lastShot[shotKey] = DateTime.Now;
			}
			if (kind == "entry")
				RecordChecklist(ex);
			string account = ex.Account.Name;
			Instrument instrument = ex.Instrument;
			DateTime time = ex.Time;
			// give the chart a moment to draw the fill marker
			Task.Delay(1500).ContinueWith(_ => CaptureCharts(account, instrument, time, kind));
		}

		// 0 = same contract, 1 = same product (other expiry), 2 = micro vs. full size (MNQ / NQ), -1 = other market
		private static int ChartRank(Instrument chart, Instrument traded)
		{
			if (chart.FullName == traded.FullName)
				return 0;
			string a = chart.MasterInstrument.Name, b = traded.MasterInstrument.Name;
			if (a == b)
				return 1;
			if (a == "M" + b || b == "M" + a)
				return 2;
			return -1;
		}

		private void CaptureCharts(string account, Instrument instrument, DateTime time, string kind)
		{
			try
			{
				List<NinjaTrader.Gui.Chart.Chart> charts = null;
				for (int attempt = 0; attempt < 3 && charts == null; attempt++)
				{
					try
					{
						charts = NinjaTrader.Core.Globals.AllWindows.OfType<NinjaTrader.Gui.Chart.Chart>().ToList();
					}
					catch (InvalidOperationException)
					{
						Thread.Sleep(100); // a window was opened or closed meanwhile
					}
				}
				if (charts == null)
					return;
				var found = new List<Tuple<NinjaTrader.Gui.Chart.Chart, int, string>>();
				foreach (NinjaTrader.Gui.Chart.Chart chart in charts)
				{
					try
					{
						chart.Dispatcher.Invoke(new Action(() =>
						{
							if (chart.WindowState == System.Windows.WindowState.Minimized)
								return;
							ChartControl cc = chart.ActiveChartControl;
							if (cc == null || cc.Instrument == null)
								return;
							int rank = ChartRank(cc.Instrument, instrument);
							if (rank < 0)
								return;
							string period = cc.BarsArray != null && cc.BarsArray.Count > 0 && cc.BarsArray[0].Bars != null
								? cc.BarsArray[0].Bars.BarsPeriod.ToString() : "";
							lock (found)
								found.Add(Tuple.Create(chart, rank, period));
						}));
					}
					catch (Exception err)
					{
						Log("TradeJournalExporter zrzut: " + err.Message, LogLevel.Warning);
					}
				}
				if (found.Count == 0)
				{
					Log("TradeJournalExporter: brak otwartego wykresu " + instrument.FullName + ", zrzut pominięty", LogLevel.Information);
					return;
				}
				int best = found.Min(f => f.Item2);
				string dir = Path.Combine(folder, "zrzuty");
				Directory.CreateDirectory(dir);
				string baseName = time.ToString("yyyy-MM-dd_HH-mm-ss", Inv) + "_" + instrument.MasterInstrument.Name + "_" + SafeName(account) + "_" + kind;
				int n = 0;
				foreach (var f in found.Where(x => x.Item2 == best).Take(MaxShotsPerFill))
				{
					n++;
					string name = baseName + "_" + n + ".png";
					string path = Path.Combine(dir, name);
					bool saved = false;
					NinjaTrader.Gui.Chart.Chart chart = f.Item1;
					chart.Dispatcher.Invoke(new Action(() =>
					{
						System.Windows.Media.Imaging.RenderTargetBitmap bmp = chart.GetScreenshot(ShareScreenshotType.Chart);
						if (bmp == null)
							return;
						var png = new System.Windows.Media.Imaging.PngBitmapEncoder();
						png.Frames.Add(System.Windows.Media.Imaging.BitmapFrame.Create(bmp));
						using (FileStream fs = File.Create(path))
							png.Save(fs);
						saved = true;
					}));
					if (!saved)
						continue;
					lock (sync)
					{
						string index = Path.Combine(folder, "zrzuty.csv");
						var sb = new StringBuilder();
						if (!File.Exists(index))
							sb.AppendLine(ShotsHeader);
						sb.AppendLine(string.Join(",", new[]
						{
							"1",
							Csv(account),
							Csv(instrument.FullName),
							time.ToString("yyyy-MM-dd HH:mm:ss.fff", Inv),
							kind,
							"zrzuty/" + name,
							Csv(f.Item3),
						}));
						File.AppendAllText(index, sb.ToString());
					}
				}
			}
			catch (Exception err)
			{
				Log("TradeJournalExporter zrzut: " + err.Message, LogLevel.Warning);
			}
		}

		private static string SafeName(string s)
		{
			var sb = new StringBuilder();
			foreach (char c in s ?? "")
				sb.Append(char.IsLetterOrDigit(c) || c == '-' ? c : '-');
			return sb.ToString();
		}

		// Cash balance of every account NinjaTrader knows (also ones without fills yet), rewritten only when something changed.
		// Accounts that report 0 (not connected yet) are written too, so the file always shows what the AddOn sees;
		// the journal ignores rows with 0.
		private void WriteBalances()
		{
			try
			{
				List<Account> accounts;
				lock (Account.All)
					accounts = Account.All.ToList();
				var rows = new List<string>();
				foreach (Account a in accounts.OrderBy(x => x.Name))
				{
					if (a == null || a.Name == "Backtest" || a.Name == "Playback101")
						continue;
					double cash = 0, realized = 0;
					string status = "";
					try
					{
						cash = a.Get(AccountItem.CashValue, Currency.UsDollar);
						realized = a.Get(AccountItem.RealizedProfitLoss, Currency.UsDollar);
						status = a.Connection != null ? a.Connection.Status.ToString() : "";
					}
					catch (Exception err)
					{
						status = "błąd: " + err.Message;
					}
					rows.Add(string.Join(",", new[] { "1", Csv(a.Name), cash.ToString("0.##", Inv), realized.ToString("0.##", Inv), Csv(status) }));
				}
				string body = string.Join("\n", rows);
				if (body == lastBalances)
					return;
				string updated = DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss", Inv);
				var sb = new StringBuilder("journal_account,account,cashValue,realizedPnl,connection,updated\n");
				foreach (string r in rows)
					sb.Append(r).Append(',').Append(updated).Append('\n');
				string file = Path.Combine(folder, "accounts.csv");
				File.WriteAllText(file, sb.ToString());
				if (lastBalances == null)
					Log("TradeJournalExporter: saldo " + rows.Count + " kont zapisane do " + file, LogLevel.Information);
				lastBalances = body;
			}
			catch (Exception err)
			{
				Log("TradeJournalExporter saldo: " + err.Message, LogLevel.Warning);
			}
		}

		private void ScheduleBars(Instrument instrument)
		{
			string key = instrument.FullName;
			lock (sync)
			{
				Timer t;
				if (barTimers.TryGetValue(key, out t))
					t.Change(TimeSpan.FromSeconds(90), Timeout.InfiniteTimeSpan);
				else
					barTimers[key] = new Timer(_ => ExportBars(instrument), null, TimeSpan.FromSeconds(90), Timeout.InfiniteTimeSpan);
			}
		}

		private void ExportBars(Instrument instrument)
		{
			DateTime to = DateTime.Now;
			ExportBars(instrument, to.AddHours(-20), to, to.Date);
		}

		private void ExportBars(Instrument instrument, DateTime from, DateTime to, DateTime fileDate)
		{
			try
			{
				var request = new BarsRequest(instrument, from, to)
				{
					BarsPeriod = new BarsPeriod { BarsPeriodType = BarsPeriodType.Minute, Value = 1 },
					TradingHours = instrument.MasterInstrument.TradingHours,
				};
				request.Request(new Action<BarsRequest, ErrorCode, string>((res, errorCode, errorMessage) =>
				{
					try
					{
						if (errorCode != ErrorCode.NoError)
						{
							Log("TradeJournalExporter: świece " + instrument.FullName + ": " + errorMessage, LogLevel.Warning);
							return;
						}
						var sb = new StringBuilder("time,open,high,low,close,volume\n");
						for (int i = 0; i < res.Bars.Count; i++)
						{
							// NinjaTrader stamps a bar with its close time; the journal wants the open time.
							DateTime start = res.Bars.GetTime(i).AddMinutes(-1);
							sb.Append(start.ToString("yyyy-MM-dd HH:mm:ss", Inv)).Append(',')
								.Append(res.Bars.GetOpen(i).ToString(Inv)).Append(',')
								.Append(res.Bars.GetHigh(i).ToString(Inv)).Append(',')
								.Append(res.Bars.GetLow(i).ToString(Inv)).Append(',')
								.Append(res.Bars.GetClose(i).ToString(Inv)).Append(',')
								.Append(res.Bars.GetVolume(i).ToString(Inv)).Append('\n');
						}
						if (res.Bars.Count == 0)
							return;
						File.WriteAllText(BarsFile(instrument, fileDate), sb.ToString());
					}
					finally
					{
						res.Dispose();
					}
				}));
			}
			catch (Exception err)
			{
				Log("TradeJournalExporter: " + err.Message, LogLevel.Warning);
			}
		}

		private string BarsFile(Instrument instrument, DateTime day)
		{
			return Path.Combine(folder, "bars-" + instrument.MasterInstrument.Name + "-" + day.ToString("yyyy-MM-dd", Inv) + ".csv");
		}

		// Finds (instrument, day) pairs of past trades that have no candles yet and requests them.
		private void Backfill()
		{
			try
			{
				var wanted = new HashSet<Tuple<string, DateTime>>();
				foreach (string file in Directory.GetFiles(folder, "*.csv"))
				{
					string name = Path.GetFileName(file);
					if (name.StartsWith("bars-", StringComparison.OrdinalIgnoreCase) || name.Equals("zrzuty.csv", StringComparison.OrdinalIgnoreCase))
						continue;
					string[] lines = File.ReadAllLines(file);
					if (lines.Length < 2)
						continue;
					char sep = lines[0].Contains(";") ? ';' : ',';
					string[] header = lines[0].Split(sep).Select(h => h.Trim().Trim('"')).ToArray();
					int iInstr = Array.FindIndex(header, h => h.Equals("instrument", StringComparison.OrdinalIgnoreCase));
					int iTime = Array.FindIndex(header, h => h.Equals("time", StringComparison.OrdinalIgnoreCase) || h.Equals("Entry time", StringComparison.OrdinalIgnoreCase));
					if (iInstr < 0 || iTime < 0)
						continue;
					foreach (string line in lines.Skip(1))
					{
						string[] parts = line.Split(sep);
						if (parts.Length <= Math.Max(iInstr, iTime))
							continue;
						DateTime t;
						string ts = parts[iTime].Trim().Trim('"');
						if (!DateTime.TryParseExact(ts, TimeFormats, Inv, DateTimeStyles.AllowWhiteSpaces, out t) &&
							!DateTime.TryParse(ts, CultureInfo.CurrentCulture, DateTimeStyles.None, out t))
							continue;
						wanted.Add(Tuple.Create(parts[iInstr].Trim().Trim('"'), t.Date));
					}
				}
				int requested = 0;
				foreach (var w in wanted.OrderByDescending(x => x.Item2))
				{
					if (requested >= MaxBackfillPerScan)
						break;
					Instrument instrument = Instrument.GetInstrument(w.Item1);
					if (instrument == null)
						continue;
					string file = BarsFile(instrument, w.Item2);
					if (w.Item2 >= DateTime.Today)
					{
						// today: refresh on every scan, so the chart keeps going after the last trade of the day
						ExportBars(instrument);
						requested++;
						continue;
					}
					string key = instrument.FullName + "|" + w.Item2.ToString("yyyy-MM-dd", Inv);
					// a file written during that day stops at the last fill; fetch the whole day once more
					if (File.Exists(file) && File.GetLastWriteTime(file) >= w.Item2.AddDays(1))
						continue;
					lock (sync)
						if (!backfillRequested.Add(key))
							continue;
					// the futures session for a day starts the previous evening
					ExportBars(instrument, w.Item2.AddHours(-8), w.Item2.AddDays(1), w.Item2);
					requested++;
				}
			}
			catch (Exception err)
			{
				Log("TradeJournalExporter backfill: " + err.Message, LogLevel.Warning);
			}
		}

		// ---------------------------------------------------------------------------------------------
		// Pre-entry checklist ("Zasady przed wejściem")
		// ---------------------------------------------------------------------------------------------

		private const string RulesFileName = "zasady.tsv";
		private const string ChecksHeader = "journal_check,account,instrument,time,checked,unchecked,confirmations,window";
		private const string OptionsFileName = "zasady-okno.txt";
		private readonly object checkLock = new object();
		private readonly HashSet<string> checkedRules = new HashSet<string>();
		private readonly HashSet<string> checkedConfs = new HashSet<string>();
		private readonly HashSet<Order> seenOrders = new HashSet<Order>();
		private PreEntryRules rules = new PreEntryRules();
		private DateTime rulesFileTime = DateTime.MinValue;
		private string[] lastSnapshot;
		private DateTime lastSnapshotAt = DateTime.MinValue;
		private string lastEntryText = "";
		private PreEntryWindow rulesWindow;
		private NTMenuItem newMenu;
		private NTMenuItem rulesMenuItem;
		private Dictionary<string, string> options;

		private void EnsureFolder()
		{
			if (folder != null)
				return;
			folder = Path.Combine(NinjaTrader.Core.Globals.UserDataDir, "journal");
			Directory.CreateDirectory(folder);
		}

		protected override void OnWindowCreated(Window window)
		{
			ControlCenter cc = window as ControlCenter;
			if (cc == null)
				return;
			try
			{
				EnsureFolder();
				newMenu = cc.FindFirst("ControlCenterMenuItemNew") as NTMenuItem;
				if (newMenu == null)
					return;
				rulesMenuItem = new NTMenuItem { Header = "Zasady przed wejściem", Style = Application.Current.TryFindResource("MainMenuItem") as Style };
				newMenu.Items.Add(rulesMenuItem);
				rulesMenuItem.Click += OnRulesMenuClick;
				if (GetOption("openAtStart", "1") == "1")
					OpenRulesWindow(null);
			}
			catch (Exception err)
			{
				Log("TradeJournalExporter menu: " + err.Message, LogLevel.Warning);
			}
		}

		protected override void OnWindowDestroyed(Window window)
		{
			if (!(window is ControlCenter) || rulesMenuItem == null)
				return;
			rulesMenuItem.Click -= OnRulesMenuClick;
			if (newMenu != null && newMenu.Items.Contains(rulesMenuItem))
				newMenu.Items.Remove(rulesMenuItem);
			rulesMenuItem = null;
			newMenu = null;
		}

		private void OnRulesMenuClick(object sender, RoutedEventArgs e)
		{
			OpenRulesWindow(null);
		}

		/// <summary>Shows the window (creates it if closed) and runs <paramref name="then"/> on its thread.</summary>
		internal void OpenRulesWindow(Action<PreEntryWindow> then)
		{
			PreEntryWindow w = rulesWindow;
			if (w != null)
			{
				w.Dispatcher.BeginInvoke(new Action(() =>
				{
					if (w.WindowState == WindowState.Minimized)
						w.WindowState = WindowState.Normal;
					w.Show();
					if (then != null)
					{
						w.Activate();
						then(w);
					}
				}));
				return;
			}
			NinjaTrader.Core.Globals.RandomDispatcher.BeginInvoke(new Action(() =>
			{
				try
				{
					if (rulesWindow != null)
					{
						OpenRulesWindow(then);
						return;
					}
					var nw = new PreEntryWindow(this);
					rulesWindow = nw;
					nw.Show();
					if (then != null)
						then(nw);
				}
				catch (Exception err)
				{
					Log("TradeJournalExporter okno zasad: " + err.Message, LogLevel.Warning);
				}
			}));
		}

		internal void Warn(string message)
		{
			Log("TradeJournalExporter " + message, LogLevel.Warning);
		}

		internal void RulesWindowClosed(PreEntryWindow w)
		{
			if (rulesWindow == w)
				rulesWindow = null;
		}

		// ----- options (journal\zasady-okno.txt, key=value) -----

		internal string GetOption(string key, string fallback)
		{
			lock (checkLock)
			{
				if (options == null)
				{
					options = new Dictionary<string, string>();
					try
					{
						EnsureFolder();
						string file = Path.Combine(folder, OptionsFileName);
						if (File.Exists(file))
							foreach (string line in File.ReadAllLines(file))
							{
								int i = line.IndexOf('=');
								if (i > 0)
									options[line.Substring(0, i).Trim()] = line.Substring(i + 1).Trim();
							}
					}
					catch (Exception err)
					{
						Log("TradeJournalExporter ustawienia okna: " + err.Message, LogLevel.Warning);
					}
				}
				string v;
				return options.TryGetValue(key, out v) ? v : fallback;
			}
		}

		internal void SetOption(string key, string value)
		{
			GetOption(key, null); // loads the file
			lock (checkLock)
			{
				options[key] = value;
				try
				{
					File.WriteAllLines(Path.Combine(folder, OptionsFileName), options.Select(kv => kv.Key + "=" + kv.Value).ToArray());
				}
				catch (Exception err)
				{
					Log("TradeJournalExporter ustawienia okna: " + err.Message, LogLevel.Warning);
				}
			}
		}

		// ----- rules from the journal -----

		/// <summary>Rules from journal\zasady.tsv, re-read when the journal rewrites the file.</summary>
		internal PreEntryRules GetRules()
		{
			try
			{
				EnsureFolder();
				string file = Path.Combine(folder, RulesFileName);
				DateTime t = File.Exists(file) ? File.GetLastWriteTimeUtc(file) : DateTime.MinValue;
				lock (checkLock)
				{
					if (t == rulesFileTime)
						return rules;
					rulesFileTime = t;
					rules = t == DateTime.MinValue ? new PreEntryRules() : PreEntryRules.Parse(File.ReadAllLines(file, Encoding.UTF8));
					// ticks of rules that no longer exist are dropped
					checkedRules.IntersectWith(rules.Rules.Select(r => r.Id));
					checkedConfs.IntersectWith(rules.Confirmations.Select(r => r.Id));
					return rules;
				}
			}
			catch (IOException)
			{
				return rules; // the journal is writing the file right now
			}
			catch (Exception err)
			{
				Log("TradeJournalExporter zasady: " + err.Message, LogLevel.Warning);
				return rules;
			}
		}

		internal bool IsChecked(bool confirmation, string id)
		{
			lock (checkLock)
				return (confirmation ? checkedConfs : checkedRules).Contains(id);
		}

		internal void SetChecked(bool confirmation, string id, bool value)
		{
			lock (checkLock)
			{
				HashSet<string> set = confirmation ? checkedConfs : checkedRules;
				if (value)
					set.Add(id);
				else
					set.Remove(id);
			}
		}

		internal void ClearChecklist()
		{
			lock (checkLock)
			{
				checkedRules.Clear();
				checkedConfs.Clear();
			}
		}

		internal List<PreEntryItem> MissingRules()
		{
			PreEntryRules r = GetRules();
			lock (checkLock)
				return r.Rules.Where(x => !checkedRules.Contains(x.Id)).ToList();
		}

		internal string LastEntryText
		{
			get { lock (checkLock) return lastEntryText; }
		}

		// ----- order reminder -----

		private void OnOrderUpdate(object sender, OrderEventArgs e)
		{
			try
			{
				Order o = e.Order;
				if (o == null || o.Account == null || o.Instrument == null)
					return;
				if (e.OrderState != OrderState.Submitted && e.OrderState != OrderState.Accepted && e.OrderState != OrderState.Working)
					return;
				lock (checkLock)
				{
					if (seenOrders.Count > 2000)
						seenOrders.Clear();
					if (!seenOrders.Add(o))
						return; // already checked when it was submitted
				}
				// only orders that open a new position: stops and targets of an ATM bracket (OCO) and orders while a
				// position is open (add-ons, exits) are left alone
				if (!string.IsNullOrEmpty(o.Oco) || (o.Name ?? "").StartsWith("Stop") || (o.Name ?? "").StartsWith("Target"))
					return;
				int net;
				lock (sync)
					netPosition.TryGetValue(PositionKey(o.Account, o.Instrument), out net);
				if (net != 0 || IsInPosition(o.Account, o.Instrument))
					return;
				lock (checkLock)
					if ((DateTime.Now - lastSnapshotAt).TotalSeconds <= 5)
						return; // the same entry on other accounts (copy trading) right after the first fill
				PreEntryRules r = GetRules();
				List<PreEntryItem> missing = MissingRules();
				string blocked = r.ActiveWindow(DateTime.Now);
				if (missing.Count == 0 && blocked == null)
					return;
				bool cancelled = false;
				if (GetOption("block", "0") == "1" && !Order.IsTerminalState(o.OrderState))
				{
					try
					{
						o.Account.Cancel(new[] { o });
						cancelled = true;
					}
					catch (Exception err)
					{
						Log("TradeJournalExporter anulowanie: " + err.Message, LogLevel.Warning);
					}
				}
				PlayAlert();
				List<string> names = missing.Select(m => m.Name).ToList();
				OpenRulesWindow(w => w.ShowWarning(o, names, blocked, cancelled));
			}
			catch (Exception err)
			{
				Log("TradeJournalExporter przypomnienie: " + err.Message, LogLevel.Warning);
			}
		}

		private static bool IsInPosition(Account account, Instrument instrument)
		{
			try
			{
				lock (account.Positions)
					return account.Positions.Any(p => p != null && p.Instrument == instrument && p.MarketPosition != MarketPosition.Flat);
			}
			catch
			{
				return false;
			}
		}

		private static void PlayAlert()
		{
			try
			{
				string wav = Path.Combine(NinjaTrader.Core.Globals.InstallDir, "sounds", "Alert2.wav");
				if (File.Exists(wav))
					new System.Media.SoundPlayer(wav).Play();
			}
			catch
			{
				// no sound is fine
			}
		}

		// ----- what was ticked at the entry fill -----

		/// <summary>
		/// Saves the checklist for an entry fill and clears it for the next trade. Entries on several accounts within
		/// a few seconds (copy trading) get the same checklist.
		/// </summary>
		private void RecordChecklist(Execution ex)
		{
			try
			{
				PreEntryRules r = GetRules();
				string[] snap;
				lock (checkLock)
				{
					if ((DateTime.Now - lastSnapshotAt).TotalSeconds > 5)
					{
						lastSnapshotAt = DateTime.Now;
						if (checkedRules.Count == 0 && checkedConfs.Count == 0)
							lastSnapshot = null; // window not used for this trade: leave the review to the journal
						else
							lastSnapshot = new[]
							{
								string.Join(";", r.Rules.Where(x => checkedRules.Contains(x.Id)).Select(x => x.Id)),
								string.Join(";", r.Rules.Where(x => !checkedRules.Contains(x.Id)).Select(x => x.Id)),
								string.Join(";", r.Confirmations.Where(x => checkedConfs.Contains(x.Id)).Select(x => x.Id)),
								r.ActiveWindow(ex.Time) ?? "",
							};
						int done = r.Rules.Count(x => checkedRules.Contains(x.Id));
						lastEntryText = "Ostatnie wejście: " + ex.Instrument.MasterInstrument.Name + " " + ex.Time.ToString("HH:mm", Inv) + " – "
							+ (lastSnapshot == null ? "bez checklisty" : "zasady " + done + "/" + r.Rules.Count);
						checkedRules.Clear();
						checkedConfs.Clear();
					}
					snap = lastSnapshot;
				}
				if (snap == null)
					return;
				lock (sync)
				{
					string file = Path.Combine(folder, "checklista.csv");
					var sb = new StringBuilder();
					if (!File.Exists(file))
						sb.AppendLine(ChecksHeader);
					sb.AppendLine(string.Join(",", new[]
					{
						"1",
						Csv(ex.Account.Name),
						Csv(ex.Instrument.FullName),
						ex.Time.ToString("yyyy-MM-dd HH:mm:ss.fff", Inv),
						snap[0], snap[1], snap[2], Csv(snap[3]),
					}));
					File.AppendAllText(file, sb.ToString());
				}
			}
			catch (Exception err)
			{
				Log("TradeJournalExporter checklista: " + err.Message, LogLevel.Warning);
			}
		}

		private void LoadSeenExecutions()
		{
			foreach (string file in Directory.GetFiles(folder, "fills-*.csv"))
			{
				foreach (string line in File.ReadLines(file).Skip(1))
				{
					string[] parts = line.Split(',');
					if (parts.Length >= 8)
						seenExecutions.Add(parts[7].Trim('"'));
				}
			}
		}

		private static string Csv(string s)
		{
			s = s ?? string.Empty;
			return s.IndexOfAny(new[] { ',', '"' }) >= 0 ? "\"" + s.Replace("\"", "\"\"") + "\"" : s;
		}
	}

	public class PreEntryItem
	{
		public string Id;
		public string Name;
		public string Detail;
		// no-trade windows only
		public string TimeZone;
		public int StartMinute;
		public int Minutes;
	}

	/// <summary>journal\zasady.tsv as written by the journal (tab separated, one item per line).</summary>
	public class PreEntryRules
	{
		public bool Found;
		public readonly List<PreEntryItem> Rules = new List<PreEntryItem>();
		public readonly List<PreEntryItem> Confirmations = new List<PreEntryItem>();
		public readonly List<PreEntryItem> Windows = new List<PreEntryItem>();
		public double MaxLossUsd;
		public double MaxLossBufferUsd;
		/// <summary>Changes whenever the content changes, so the window knows when to rebuild its lists.</summary>
		public string Version = "";

		private static readonly Dictionary<string, string> WindowsZones = new Dictionary<string, string>
		{
			{ "America/New_York", "Eastern Standard Time" },
			{ "America/Chicago", "Central Standard Time" },
			{ "Europe/London", "GMT Standard Time" },
			{ "Europe/Berlin", "W. Europe Standard Time" },
			{ "Europe/Warsaw", "Central European Standard Time" },
			{ "Asia/Tokyo", "Tokyo Standard Time" },
		};

		public static PreEntryRules Parse(string[] lines)
		{
			var r = new PreEntryRules { Found = true, Version = string.Join("\n", lines) };
			foreach (string line in lines)
			{
				if (line.Length == 0 || line.StartsWith("#"))
					continue;
				string[] p = line.Split('\t');
				switch (Field(p, 0))
				{
					case "rule":
						r.Rules.Add(new PreEntryItem { Id = Field(p, 1), Name = Field(p, 2), Detail = Field(p, 3) });
						break;
					case "conf":
						r.Confirmations.Add(new PreEntryItem { Id = Field(p, 1), Name = Field(p, 2), Detail = Field(p, 3) });
						break;
					case "window":
						string[] hm = Field(p, 4).Split(':');
						int h, m, minutes;
						if (hm.Length < 2 || !int.TryParse(hm[0], out h) || !int.TryParse(hm[1], out m) || !int.TryParse(Field(p, 5), out minutes))
							break;
						r.Windows.Add(new PreEntryItem { Id = Field(p, 1), Name = Field(p, 2), TimeZone = Field(p, 3), Detail = Field(p, 4), StartMinute = h * 60 + m, Minutes = minutes });
						break;
					case "maxloss":
						double.TryParse(Field(p, 1), NumberStyles.Any, CultureInfo.InvariantCulture, out r.MaxLossUsd);
						double.TryParse(Field(p, 2), NumberStyles.Any, CultureInfo.InvariantCulture, out r.MaxLossBufferUsd);
						break;
				}
			}
			return r;
		}

		private static string Field(string[] p, int i)
		{
			return i < p.Length ? p[i].Trim() : "";
		}

		public static TimeZoneInfo FindZone(string iana)
		{
			string id;
			if (!WindowsZones.TryGetValue(iana ?? "", out id))
				id = iana;
			try
			{
				return TimeZoneInfo.FindSystemTimeZoneById(id);
			}
			catch
			{
				return null;
			}
		}

		/// <summary>Minutes since the window opened (0..Minutes-1), or minus the minutes until it opens; null on weekends or unknown zones.</summary>
		public static int? Offset(PreEntryItem w, DateTime localTime)
		{
			TimeZoneInfo tz = FindZone(w.TimeZone);
			if (tz == null)
				return null;
			DateTime market = TimeZoneInfo.ConvertTime(DateTime.SpecifyKind(localTime, DateTimeKind.Unspecified), TimeZoneInfo.Local, tz);
			if (market.DayOfWeek == DayOfWeek.Saturday || market.DayOfWeek == DayOfWeek.Sunday)
				return null;
			return market.Hour * 60 + market.Minute - w.StartMinute;
		}

		/// <summary>Text for the no-trade window open at this (local) time, or null.</summary>
		public string ActiveWindow(DateTime localTime)
		{
			foreach (PreEntryItem w in Windows)
			{
				int? off = Offset(w, localTime);
				if (off == null || off < 0 || off >= w.Minutes)
					continue;
				DateTime end = localTime.AddMinutes(w.Minutes - off.Value);
				return w.Name + ": bez wejść do " + end.ToString("HH:mm", CultureInfo.InvariantCulture) + " (" + w.Minutes + " min od otwarcia " + w.Detail + ")";
			}
			return null;
		}

		/// <summary>Text for a no-trade window starting within <paramref name="minutesAhead"/> minutes, or null.</summary>
		public string UpcomingWindow(DateTime localTime, int minutesAhead)
		{
			foreach (PreEntryItem w in Windows)
			{
				int? off = Offset(w, localTime);
				if (off == null || off >= 0 || off < -minutesAhead)
					continue;
				return w.Name + ": okno bez wejść za " + (-off.Value) + " min";
			}
			return null;
		}
	}

	/// <summary>"Zasady przed wejściem": checklist next to the chart, filled from the journal's rules.</summary>
	public class PreEntryWindow : NTWindow
	{
		// frozen, so windows opened later on another thread can use them
		private static readonly Media.Brush Green = Solid(0x2E, 0x7D, 0x32);
		private static readonly Media.Brush Amber = Solid(0xB2, 0x6A, 0x00);
		private static readonly Media.Brush Red = Solid(0xC6, 0x28, 0x28);
		private static readonly Media.Brush Grey = Solid(0x55, 0x5B, 0x66);

		private static Media.Brush Solid(byte r, byte g, byte b)
		{
			var brush = new Media.SolidColorBrush(Media.Color.FromRgb(r, g, b));
			brush.Freeze();
			return brush;
		}

		private readonly TradeJournalExporter addOn;
		private readonly StackPanel rulesPanel = new StackPanel();
		private readonly WrapPanel confPanel = new WrapPanel();
		private readonly Border statusBorder = new Border { Padding = new Thickness(8, 6, 8, 6), CornerRadius = new CornerRadius(4), Margin = new Thickness(0, 0, 0, 6) };
		private readonly TextBlock statusText = new TextBlock { Foreground = Media.Brushes.White, FontWeight = FontWeights.SemiBold, TextWrapping = TextWrapping.Wrap };
		private readonly Border warnBorder = new Border { Background = Red, Padding = new Thickness(8), CornerRadius = new CornerRadius(4), Margin = new Thickness(0, 0, 0, 6), Visibility = Visibility.Collapsed };
		private readonly TextBlock warnText = new TextBlock { Foreground = Media.Brushes.White, TextWrapping = TextWrapping.Wrap };
		private readonly Button cancelButton = new Button { Content = "Anuluj zlecenie", Margin = new Thickness(0, 6, 6, 0), Padding = new Thickness(8, 2, 8, 2) };
		private readonly TextBlock infoText = new TextBlock { TextWrapping = TextWrapping.Wrap, Margin = new Thickness(0, 8, 0, 0), Opacity = 0.85 };
		private readonly TextBlock lastEntry = new TextBlock { TextWrapping = TextWrapping.Wrap, Opacity = 0.7, Margin = new Thickness(0, 4, 0, 0) };
		private readonly TextBlock rulesHeader = new TextBlock { FontWeight = FontWeights.SemiBold, Margin = new Thickness(0, 2, 0, 4) };
		private readonly TextBlock confHeader = new TextBlock { Text = "Potwierdzenia (do statystyk)", FontWeight = FontWeights.SemiBold, Margin = new Thickness(0, 10, 0, 4) };
		private readonly List<Order> warnedOrders = new List<Order>();
		private readonly DispatcherTimer timer;
		private string shownVersion;
		private bool refreshing;

		public PreEntryWindow(TradeJournalExporter addOn)
		{
			this.addOn = addOn;
			Caption = "Zasady przed wejściem";
			Width = ReadDouble("width", 340);
			Height = ReadDouble("height", 560);
			double left = ReadDouble("left", double.NaN), top = ReadDouble("top", double.NaN);
			if (!double.IsNaN(left) && !double.IsNaN(top)
				&& left > SystemParameters.VirtualScreenLeft - 50 && left < SystemParameters.VirtualScreenLeft + SystemParameters.VirtualScreenWidth - 50
				&& top > SystemParameters.VirtualScreenTop - 20 && top < SystemParameters.VirtualScreenTop + SystemParameters.VirtualScreenHeight - 50)
			{
				WindowStartupLocation = WindowStartupLocation.Manual;
				Left = left;
				Top = top;
			}
			Topmost = addOn.GetOption("topmost", "1") == "1";
			Content = Build();
			Closed += OnClosed;
			timer = new DispatcherTimer { Interval = TimeSpan.FromSeconds(3) };
			timer.Tick += (s, e) => Refresh();
			timer.Start();
			Refresh();
		}

		private double ReadDouble(string key, double fallback)
		{
			double v;
			return double.TryParse(addOn.GetOption(key, ""), NumberStyles.Any, CultureInfo.InvariantCulture, out v) ? v : fallback;
		}

		private UIElement Build()
		{
			var root = new DockPanel { Margin = new Thickness(10) };

			statusBorder.Child = statusText;
			DockPanel.SetDock(statusBorder, Dock.Top);
			root.Children.Add(statusBorder);

			var warnPanel = new StackPanel();
			warnPanel.Children.Add(warnText);
			var warnButtons = new StackPanel { Orientation = Orientation.Horizontal };
			cancelButton.Click += (s, e) => CancelWarnedOrders();
			var okButton = new Button { Content = "Rozumiem", Margin = new Thickness(0, 6, 0, 0), Padding = new Thickness(8, 2, 8, 2) };
			okButton.Click += (s, e) => HideWarning();
			warnButtons.Children.Add(cancelButton);
			warnButtons.Children.Add(okButton);
			warnPanel.Children.Add(warnButtons);
			warnBorder.Child = warnPanel;
			DockPanel.SetDock(warnBorder, Dock.Top);
			root.Children.Add(warnBorder);

			var bottom = new StackPanel { Margin = new Thickness(0, 8, 0, 0) };
			var clear = new Button { Content = "Wyczyść checklistę", HorizontalAlignment = HorizontalAlignment.Left, Padding = new Thickness(8, 2, 8, 2) };
			clear.Click += (s, e) =>
			{
				addOn.ClearChecklist();
				Refresh();
			};
			bottom.Children.Add(clear);
			bottom.Children.Add(Option("Zawsze na wierzchu", "topmost", "1", v => Topmost = v));
			bottom.Children.Add(Option("Otwieraj przy starcie NinjaTradera", "openAtStart", "1", null));
			var block = Option("Blokuj wejście bez zasad (anuluje zlecenie)", "block", "0", null);
			block.ToolTip = "Zlecenie otwierające pozycję, wysłane bez kompletu zasad albo w oknie bez wejść, zostaje od razu anulowane. "
				+ "Zlecenie rynkowe zwykle wypełnia się szybciej, niż da się je anulować: blokada działa pewnie dla zleceń limit i stop.";
			bottom.Children.Add(block);
			bottom.Children.Add(lastEntry);
			DockPanel.SetDock(bottom, Dock.Bottom);
			root.Children.Add(bottom);

			var list = new StackPanel();
			list.Children.Add(rulesHeader);
			list.Children.Add(rulesPanel);
			list.Children.Add(confHeader);
			list.Children.Add(confPanel);
			list.Children.Add(infoText);
			root.Children.Add(new ScrollViewer { Content = list, VerticalScrollBarVisibility = ScrollBarVisibility.Auto });
			return root;
		}

		private CheckBox Option(string text, string key, string fallback, Action<bool> apply)
		{
			var box = new CheckBox { Content = text, IsChecked = addOn.GetOption(key, fallback) == "1", Margin = new Thickness(0, 6, 0, 0) };
			RoutedEventHandler changed = (s, e) =>
			{
				bool v = box.IsChecked == true;
				addOn.SetOption(key, v ? "1" : "0");
				if (apply != null)
					apply(v);
			};
			box.Checked += changed;
			box.Unchecked += changed;
			return box;
		}

		private CheckBox ItemBox(PreEntryItem item, bool confirmation)
		{
			var box = new CheckBox
			{
				Content = new TextBlock { Text = item.Name, TextWrapping = TextWrapping.Wrap },
				Tag = item.Id,
				Margin = confirmation ? new Thickness(0, 2, 12, 2) : new Thickness(0, 3, 0, 3),
				ToolTip = string.IsNullOrEmpty(item.Detail) ? null : item.Detail,
			};
			RoutedEventHandler changed = (s, e) =>
			{
				if (refreshing)
					return;
				addOn.SetChecked(confirmation, item.Id, box.IsChecked == true);
				Refresh();
			};
			box.Checked += changed;
			box.Unchecked += changed;
			return box;
		}

		internal void Refresh()
		{
			PreEntryRules r = addOn.GetRules();
			refreshing = true;
			try
			{
				if (r.Version != shownVersion)
				{
					shownVersion = r.Version;
					rulesPanel.Children.Clear();
					confPanel.Children.Clear();
					foreach (PreEntryItem item in r.Rules)
						rulesPanel.Children.Add(ItemBox(item, false));
					foreach (PreEntryItem item in r.Confirmations)
						confPanel.Children.Add(ItemBox(item, true));
					confHeader.Visibility = r.Confirmations.Count > 0 ? Visibility.Visible : Visibility.Collapsed;
				}
				// the AddOn clears the checklist after an entry fill
				foreach (CheckBox b in rulesPanel.Children.OfType<CheckBox>())
					b.IsChecked = addOn.IsChecked(false, (string)b.Tag);
				foreach (CheckBox b in confPanel.Children.OfType<CheckBox>())
					b.IsChecked = addOn.IsChecked(true, (string)b.Tag);
			}
			finally
			{
				refreshing = false;
			}

			DateTime now = DateTime.Now;
			int missing = addOn.MissingRules().Count;
			string active = r.ActiveWindow(now);
			rulesHeader.Text = "Zasady przed wejściem (" + (r.Rules.Count - missing) + "/" + r.Rules.Count + ")";
			if (!r.Found)
			{
				statusBorder.Background = Grey;
				statusText.Text = "Brak zasad z dziennika. Otwórz dziennik z połączonym folderem journal: zapisze tu plik zasady.tsv.";
			}
			else if (active != null)
			{
				statusBorder.Background = Red;
				statusText.Text = "⛔ " + active;
			}
			else if (missing > 0)
			{
				statusBorder.Background = Amber;
				statusText.Text = "Odhacz zasady przed wejściem: brakuje " + missing + " z " + r.Rules.Count;
			}
			else
			{
				statusBorder.Background = Green;
				statusText.Text = "✔ Wszystkie zasady odhaczone, możesz wchodzić";
			}

			var info = new List<string>();
			if (r.MaxLossUsd > 0)
				info.Add("Max strata na trade: " + r.MaxLossUsd.ToString("0.##", CultureInfo.InvariantCulture) + " USD"
					+ (r.MaxLossBufferUsd > 0 ? " (+" + r.MaxLossBufferUsd.ToString("0.##", CultureInfo.InvariantCulture) + " bufor)" : "") + ". SL ustawiony przed wejściem?");
			string upcoming = r.UpcomingWindow(now, 15);
			if (upcoming != null)
				info.Add("⏰ " + upcoming);
			foreach (PreEntryItem w in r.Windows)
				info.Add("Bez wejść: " + w.Name + " " + w.Detail + " +" + w.Minutes + " min (czas rynku)");
			infoText.Text = string.Join("\n", info);
			lastEntry.Text = addOn.LastEntryText;
		}

		/// <summary>An order that opens or adds to a position went out with rules not ticked or inside a no-trade window.</summary>
		internal void ShowWarning(Order order, List<string> missing, string window, bool cancelled)
		{
			warnedOrders.RemoveAll(o => Order.IsTerminalState(o.OrderState));
			if (!cancelled)
				warnedOrders.Add(order);
			var sb = new StringBuilder();
			sb.Append(DateTime.Now.ToString("HH:mm:ss", CultureInfo.InvariantCulture)).Append("  ")
				.Append(order.OrderAction).Append(' ').Append(order.Quantity).Append(' ').Append(order.Instrument.FullName)
				.Append(" (").Append(order.Account.Name).Append(")\n");
			sb.Append(cancelled ? "Zlecenie ANULOWANE: blokada wejścia bez zasad." : "Zlecenie wysłane bez kompletu zasad.");
			if (window != null)
				sb.Append("\n⛔ ").Append(window);
			if (missing.Count > 0)
				sb.Append("\nNieodhaczone: ").Append(string.Join(", ", missing));
			warnText.Text = sb.ToString();
			cancelButton.Visibility = warnedOrders.Count > 0 ? Visibility.Visible : Visibility.Collapsed;
			warnBorder.Visibility = Visibility.Visible;
			Refresh();
		}

		private void CancelWarnedOrders()
		{
			foreach (Order o in warnedOrders.Where(x => !Order.IsTerminalState(x.OrderState)).ToList())
			{
				try
				{
					o.Account.Cancel(new[] { o });
				}
				catch (Exception err)
				{
					addOn.Warn("anulowanie: " + err.Message);
				}
			}
			HideWarning();
		}

		private void HideWarning()
		{
			warnedOrders.Clear();
			warnBorder.Visibility = Visibility.Collapsed;
		}

		private void OnClosed(object sender, EventArgs e)
		{
			timer.Stop();
			if (WindowState == WindowState.Normal)
			{
				addOn.SetOption("left", Left.ToString(CultureInfo.InvariantCulture));
				addOn.SetOption("top", Top.ToString(CultureInfo.InvariantCulture));
				addOn.SetOption("width", Width.ToString(CultureInfo.InvariantCulture));
				addOn.SetOption("height", Height.ToString(CultureInfo.InvariantCulture));
			}
			addOn.RulesWindowClosed(this);
		}
	}
}
