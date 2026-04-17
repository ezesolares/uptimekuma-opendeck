# Uptime Kuma OpenDeck Plugin

![Uptime Kuma Plugin Icon](icons/plugin.png)

A modern and dynamic **OpenDeck** plugin (Stream Deck compatible) that allows you to monitor your **Uptime Kuma** services directly from your physical keys with real-time visualizations.

---

## 🚀 Key Features

- **📊 Dynamic Visualization**: Forget static icons. The plugin generates **real-time SVG images** with precise metrics.
- **🔄 Metric Cycling**: Press the key to toggle between:
  - **Average Ping** (last 24h)
  - **Current Ping**
  - **Uptime** (24 hours)
  - **Uptime** (30 days)
- **🌓 Visual States**: Integrated dynamic colors:
  - 🟢 **Green**: Online / UP
  - 🔴 **Red**: Offline / DOWN
  - 🟠 **Orange**: Paused
  - 🔘 **Grey**: Waiting for data or connecting
- **🛠️ Flexible Configuration**:
  - Support for **API Tokens** and credentials (Username/Password).
  - Selection of individual Monitors or Groups.
  - **Custom Names**: Override the Uptime Kuma name with your own.
  - **Configurable Actions**: Choose whether pressing the key cycles metrics or pauses/resumes the monitor.
- **⚡ Optimized**: Smart reconnection logic to avoid server overload and keep data fresh.

---

## 🛠️ Installation and Development

### Requirements
- **OpenDeck** installed on Linux.
- **Node.js 20+**.
- An **Uptime Kuma** instance accessible via WebSocket.

### Quick Setup
1. Clone the repository.
2. Install dependencies:
   ```bash
   npm install
   ```
3. Compile the plugin:
   ```bash
   npm run build
   ```
4. Deploy to the OpenDeck plugins folder:
   ```bash
   npm run deploy
   ```

---

## ⚙️ Plugin Configuration

Once installed, open the **Property Inspector** in OpenDeck to configure:

1. **URL**: Your Uptime Kuma address (e.g., `https://uptime.example.com`).
2. **Authentication**: Provide an API Token or your Username/Password.
3. **Monitor**: Click "Load Monitors" to fetch the list of configured services.
4. **Custom Name**: (Optional) If the monitor name is too long, you can set a short alias.

---

## 👨‍💻 Credits

- **Author**: Ramiro Tasquer + AI

---

## 📄 License

This project is licensed under the MIT License. Feel free to use, modify, and share it.
