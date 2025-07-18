require("dotenv").config();
const express = require("express");
const cors = require("cors");
const { MongoClient, ServerApiVersion } = require('mongodb');

const app = express();
const port = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());

const uri = `mongodb+srv://${process.env.DB_USER}:${process.env.DB_PASS}@cluster0.ljb3mts.mongodb.net/?retryWrites=true&w=majority&appName=Cluster0`;

const client = new MongoClient(uri, {
  serverApi: {
    version: ServerApiVersion.v1,
    strict: true,
    deprecationErrors: true,
  },
});

let classesCollection;

async function run() {
  try {
    await client.connect();
    const db = client.db("EduManageDB");
    classesCollection = db.collection("classes");
    console.log("MongoDB connected and classesCollection ready");
  } catch (err) {
    console.error(err);
  }
}
run().catch(console.dir);

// Default route
app.get("/", (req, res) => {
  res.send("EduManage Server is Running");
});

// Get all classes
app.get("/classes", async (req, res) => {
  try {
    const classes = await classesCollection.find().toArray();
    res.json(classes);
  } catch (err) {
    res.status(500).json({ message: "Failed to fetch classes" });
  }
});

app.listen(port, () => {
  console.log(`Server running on port ${port}`);
});
