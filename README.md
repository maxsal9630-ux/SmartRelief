# SmartRelief

**SmartRelief** is a disaster planning and simulation tool focused on helping communities better prepare for natural disasters. Built specifically for towns in Connecticut, the app models how emergency supplies can be distributed more fairly and efficiently across different towns depending on the type and severity of the disaster.

The tool is designed to be intuitive for a wide range of users, whether individuals looking to understand how a disaster might affect their town, or planners interested in simulating broader regional outcomes.

## About the App

SmartRelief simulates the effects of various disaster scenarios—including floods, blizzards, and wildfires—on different towns using real data such as population, geographic location, and vulnerability indicators.

The user interface is split into two primary modes:

- **Quick Mode** focuses on a single town. Users can select their town, adjust household size, and see how many resources they might receive based on the selected disaster and severity.
- **Planner Mode** gives users the ability to simulate how aid is distributed across multiple towns. This mode includes customization of resource distribution models—based on either total need or a blend of need and population equity—and uses the Gini coefficient to display how fairly the aid is distributed.

## Features

- Simulates three disaster types (flood, blizzard, wildfire) using real demographic and geographic town-level data
- Resource allocation engine that adjusts based on severity, equity settings, and household data
- Dynamic sliders for customizing severity, total aid, household size, and equity lambda
- Visualization of aid distribution with bar charts and real-time recalculation
- CSV export of results for further analysis
- Searchable town selection and population-based vulnerability indicators

## Technology Stack

- React (Vite-based)
- Chart.js for allocation graphing
- Leaflet.js for geographic visualization
- Custom CSV data integration and lightweight parsing

## Setup and Running

To run the app locally:

```bash
cd frontend
npm install
npm run dev

cd backend
python -m venv .venv
source .venv/bin/activate  # On Windows: .venv\Scripts\activate
pip install -r requirements.txt

uvicorn app:app --reload --port 8000
```
## Known Issue: The Mysterious Gray Map

The map in Planner Mode sometimes shows up as a mysterious grey box when you first switch tabs. You just need to resize the window or zoom in/out with Cmd + or Cmd - and it will no longer be grey.

I genuinely scoured the internet for a solid fix, inlcuding forums, docs, GitHub issues, you name it, but couldn’t find anything that worked 100% of the time.

## Author
SmartReleif was created by Max Salvestrini, for the 2025 Congressional App Challenge.
