using System;
using System.Drawing;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace OrangeCheckin {
 internal static class Program {
  [STAThread] internal static void Main(){
   bool first;
   using(var mutex=new Mutex(true,@"Local\OrangeAestheticsCheckinDemo",out first)){
    if(!first){MessageBox.Show("Orange Aesthetics Check-In is already running in the system tray.");return;}
    Application.EnableVisualStyles();Application.SetCompatibleTextRenderingDefault(false);
    Config config=null;
    try{config=Settings.Load();}catch{MessageBox.Show("Saved demo settings could not be opened. Reconfigure this station.");}
    if(config==null)using(var form=new SetupForm(null)){if(form.ShowDialog()!=DialogResult.OK)return;config=form.Result;}
    using(var tray=new Tray(config))Application.Run(tray);
   }
  }
 }
 internal sealed class SetupForm:Form {
  private ComboBox devices=new ComboBox(),baud=new ComboBox();
  private NumericUpDown apiPort=new NumericUpDown();
  private TextBox key=new TextBox();
  private Label note=new Label();
  internal Config Result{get;private set;}
  internal SetupForm(Config old){
   Text="Orange Aesthetics Check-In | Local demo setup";Width=540;Height=365;
   FormBorderStyle=FormBorderStyle.FixedDialog;MaximizeBox=false;MinimizeBox=false;StartPosition=FormStartPosition.CenterScreen;
   var layout=new TableLayoutPanel{Dock=DockStyle.Fill,Padding=new Padding(14),ColumnCount=1,AutoScroll=true};
   Controls.Add(layout);
   layout.Controls.Add(new Label{Text="LOCAL DEMO ONLY — no real patients or production connection.",AutoSize=true});
   layout.Controls.Add(new Label{Text="Paired USB serial device",AutoSize=true});
   devices.DropDownStyle=ComboBoxStyle.DropDownList;devices.Width=470;layout.Controls.Add(devices);
   var refresh=new Button{Text="Refresh USB devices",AutoSize=true};refresh.Click+=(s,e)=>LoadDevices(old);layout.Controls.Add(refresh);
   layout.Controls.Add(new Label{Text="Baud rate (match scanner configuration)",AutoSize=true});
   baud.DropDownStyle=ComboBoxStyle.DropDownList;baud.Items.AddRange(new object[]{9600,19200,38400,57600,115200});baud.SelectedItem=old==null?9600:old.Baud;layout.Controls.Add(baud);
   layout.Controls.Add(new Label{Text="Local demo server port",AutoSize=true});apiPort.Minimum=1024;apiPort.Maximum=65535;apiPort.Value=old==null?8789:old.ApiPort;layout.Controls.Add(apiPort);
   layout.Controls.Add(new Label{Text="Expiring demo station credential (not staff login)",AutoSize=true});
   key.UseSystemPasswordChar=true;key.Width=470;key.MaxLength=48;key.Text=old==null?"":old.StationKey;layout.Controls.Add(key);
   var save=new Button{Text="Save and start",AutoSize=true};save.Click+=(s,e)=>Save();layout.Controls.Add(save);AcceptButton=save;
   note.AutoSize=true;note.MaximumSize=new Size(470,0);layout.Controls.Add(note);LoadDevices(old);
  }
  private void LoadDevices(Config old){
   devices.Items.Clear();
   try{foreach(var d in Devices.List()){int i=devices.Items.Add(d);if(old!=null&&d.PortName==old.PortName&&String.Equals(d.Instance,old.Instance,StringComparison.OrdinalIgnoreCase))devices.SelectedIndex=i;}}
   catch{note.Text="Could not enumerate USB serial devices.";}
   if(devices.Items.Count==0)note.Text="Connect a scanner configured for USB-COM mode, then refresh.";
  }
  private void Save(){
   var device=devices.SelectedItem as Device;
   if(device==null){note.Text="Choose the exact USB serial scanner.";return;}
   try{
    var cfg=new Config{PortName=device.PortName,Instance=device.Instance,Baud=(int)baud.SelectedItem,ApiPort=(int)apiPort.Value,StationKey=key.Text};
    cfg.Validate();if(!Devices.Paired(cfg))throw new InvalidOperationException();
    Settings.Save(cfg);Result=cfg;key.Clear();DialogResult=DialogResult.OK;Close();
   }catch{note.Text="Settings not accepted. Check the paired scanner and demo credential.";}
  }
 }
 internal sealed class Tray:ApplicationContext {
  private readonly NotifyIcon icon;
  private readonly Control marshal=new Control();
  private readonly ToolStripMenuItem label=new ToolStripMenuItem("Local demo — starting"){Enabled=false};
  private readonly ToolStripMenuItem toggle=new ToolStripMenuItem("Pause");
  private readonly ToolStripMenuItem settings=new ToolStripMenuItem("Settings");
  private readonly ToolStripMenuItem exit=new ToolStripMenuItem("Exit");
  private Config config;private CancellationTokenSource cancellation;private Task worker;private bool changing,exiting;
  private string latest="Starting";private DateTime lastBalloon=DateTime.MinValue;
  internal Tray(Config cfg){
   config=cfg;marshal.CreateControl();var handle=marshal.Handle;
   var menu=new ContextMenuStrip();menu.Items.Add(label);menu.Items.Add(new ToolStripSeparator());menu.Items.Add(toggle);menu.Items.Add(settings);menu.Items.Add(exit);
   icon=new NotifyIcon{Icon=SystemIcons.Information,Text="Orange Aesthetics Check-In (demo)",Visible=true,ContextMenuStrip=menu};
   icon.DoubleClick+=(s,e)=>MessageBox.Show(latest,"Orange Aesthetics Check-In — demo");
   toggle.Click+=async(s,e)=>{if(changing)return;SetChanging(true);try{if(worker!=null){await StopAsync();Update("Paused. Select Resume to listen.",false);}else Start();}finally{SetChanging(false);}};
   settings.Click+=async(s,e)=>{
    if(changing)return;SetChanging(true);
    try{await StopAsync();using(var form=new SetupForm(config)){if(form.ShowDialog()==DialogResult.OK)config=form.Result;}Start();}
    finally{SetChanging(false);}
   };
   exit.Click+=async(s,e)=>{if(changing)return;SetChanging(true);exiting=true;await StopAsync();icon.Visible=false;ExitThread();};
   Start();
  }
  private void SetChanging(bool state){changing=state;toggle.Enabled=settings.Enabled=exit.Enabled=!state;toggle.Text=worker==null?"Resume":"Pause";}
  private void Start(){
   if(worker!=null)return;
   var current=new CancellationTokenSource();cancellation=current;
   worker=Task.Run(()=>new Scanner(config,(message,notify)=>{
    try{marshal.BeginInvoke(new Action(()=>{if(!exiting&&ReferenceEquals(cancellation,current)&&!current.IsCancellationRequested)Update(message,notify);}));}catch(InvalidOperationException){}
   }).Run(current.Token));
   toggle.Text="Pause";
  }
  private async Task StopAsync(){
   if(worker==null)return;
   var running=worker;var current=cancellation;current.Cancel();
   try{await running;}catch{}
   worker=null;cancellation=null;current.Dispose();toggle.Text="Resume";
  }
  private void Update(string message,bool notify){
   latest=message;label.Text=message;
   // Never show member identifiers or raw scanned data, only generic confirmation.
   if(notify&&(DateTime.UtcNow-lastBalloon).TotalSeconds>=2){lastBalloon=DateTime.UtcNow;icon.ShowBalloonTip(3000,"Orange Aesthetics Check-In (demo)",message,ToolTipIcon.Info);}
  }
  protected override void Dispose(bool disposing){
   if(disposing){if(cancellation!=null)cancellation.Cancel();icon.Visible=false;icon.Dispose();marshal.Dispose();}
   base.Dispose(disposing);
  }
 }
}
