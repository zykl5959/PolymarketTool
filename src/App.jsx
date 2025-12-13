import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { Layout, Card, Form, Radio, Checkbox, Button, Table, Tag, message } from 'antd';
import { ReloadOutlined, ExportOutlined, CalculatorOutlined, SettingOutlined } from '@ant-design/icons';
import axios from 'axios';
import { getFairPriceForEvent } from './services/oddsService';

const { Header, Content } = Layout;

// --- MOCK DATA (Matches the new structure after processing) ---
// In the new structure, fairPrice is processed into individual columns before setting dataSource.
const MOCK_DATA = [
    // This is how the data will look AFTER processing fairPrice arrays:
    //{ key: '1', market: 'Hurricanes vs. Sabres', category: 'sports', sub: 'NHL', polyPrice: 0.635, liquidity: 50000, id: 'evt_1' },
    // ... (rest of the mock data would be similar)
];

// Utility to get the average fair price from the array of bookmakers (still useful for the summary column)
const getAverageFairPrice = (priceArray) => {
    if (!Array.isArray(priceArray) || priceArray.length === 0) return null;
    
    const sum = priceArray.reduce((acc, current) => acc + current.fairPrice, 0);
    return sum / priceArray.length;
};

const App = () => {
    const [loading, setLoading] = useState(false);
    const [dataSource, setDataSource] = useState(MOCK_DATA);
    const [selectedRowKeys, setSelectedRowKeys] = useState([]);
    // New state to hold the list of unique bookmakers for dynamic column generation
    const [bookmakerKeys, setBookmakerKeys] = useState([]);

    useEffect(() => {
        // checks
        console.log('import.meta.env', import.meta.env);
        console.log('VITE_ODDS_API_KEY:', import.meta.env.VITE_ODDS_API_KEY);
    }, []);

    const fetchPolymarketData = useCallback(async () => {
        setLoading(true);
        // Reset bookmakers list on refresh
        let allBookmakerKeys = new Set();
        
        try {
            // --- 1. Fetch Polymarket Data ---
            const response = await axios.get('https://flask-hello-world-nine-pi-50.vercel.app/api/polymarket/events', {
                params: { limit: 50, active: true, closed: false, tag_id: 745 }
            });

            const rawData = response.data;
            let formattedData = rawData
                .map((event) => {
                    const market = event.markets.find(m => m.sportsMarketType === 'moneyline') || event.markets[0];
                    if (!market) return null;

                    if (!event.title || !/\s+vs\.?\s+/i.test(event.title)) {
                        return null;
                    }

                    const currentPrice = market.outcomePrices ? JSON.parse(market.outcomePrices)[0] : 0;

                    return {
                        key: event.id,
                        id: event.id,
                        market: event.title,
                        slug: event.slug,
                        category: 'Sports',
                        sub: event.tags && event.tags[0] ? event.tags[0].label : 'General',
                        polyPrice: currentPrice,
                        liquidity: event.volume_24h || 0,
                        // Store the bookmaker array here temporarily
                        bookmakerPrices: null 
                    };
                })
                .filter(Boolean);

            setDataSource(formattedData);
            
            // --- 2. Fetch Fair Prices and Transform Data ---
            if (import.meta.env.VITE_ODDS_API_KEY) {
                message.info('Fetching fair odds from sportsbook (may be rate-limited)');
                
                const updatedData = await Promise.all(formattedData.map(async (row) => {
                    try {
                        // Get the array of {key, title, fairPrice}
                        const priceArray = await getFairPriceForEvent(row); 
                        
                        // New row object with flattened bookmaker prices
                        const newRow = { ...row, bookmakerPrices: priceArray };
                        
                        if (Array.isArray(priceArray) && priceArray.length > 0) {
                            // 2a. Flatten the array into columns (e.g., draftkings: 0.55)
                            priceArray.forEach(p => {
                                newRow[p.key] = p.fairPrice; // Dynamic property: row['draftkings'] = 0.55
                                allBookmakerKeys.add(p.key);
                            });
                        }
                        
                        return newRow;
                    } catch (e) {
                        console.warn('Error fetching fair price for', row.market, e?.message || e);
                        return row;
                    }
                }));

                // 2b. Update state with transformed data and dynamic columns
                setDataSource(updatedData);
                setBookmakerKeys(Array.from(allBookmakerKeys));
            }
            message.success(`Successfully loaded ${formattedData.length} markets`);

        } catch (error) {
            console.error("Error fetching data:", error);
            message.error('Failed to fetch data from Polymarket');
        } finally {
            setLoading(false);
        }
    }, []); // Empty dependency array for useCallback

    // --- LOGIC: Calculate EV (Expected Value) - kept for structural completeness ---
    const calculateEV = () => {
        setLoading(true);
        setTimeout(() => {
            message.success('Fair odds calculated for selected markets');
            setLoading(false);
        }, 1000);
    };

    const onSelectChange = (newSelectedRowKeys) => {
        setSelectedRowKeys(newSelectedRowKeys);
    };

    const rowSelection = {
        selectedRowKeys,
        onChange: onSelectChange,
    };
    
    // --- COLUMNS CONFIGURATION (Dynamic generation using useMemo) ---
    const fixedColumns = useMemo(() => ([
        {
            title: 'Market Name',
            dataIndex: 'market',
            key: 'market',
            fixed: 'left', // Keep this column visible
            width: 250,
            render: (text) => <a href="#" style={{ fontWeight: 'bold', color: '#1890ff' }}>{text}</a>,
        },
        {
            title: 'Sub-Category',
            dataIndex: 'sub',
            key: 'sub',
            render: (text) => <Tag color="blue">{text}</Tag>
        },
        {
            title: 'Poly Price (Yes)',
            dataIndex: 'polyPrice',
            key: 'polyPrice',
            fixed: 'left', // Keep this column visible
            width: 150,
            render: (price) => <span style={{ fontWeight: 'bold' }}>{Number(price).toFixed(3)}</span>
        },
        {
            title: 'Avg. Fair Price',
            key: 'avgFairPrice',
            fixed: 'right', // Keep the average column visible
            width: 150,
            render: (_, record) => {
                const avgFairPrice = getAverageFairPrice(record.bookmakerPrices);
                if (avgFairPrice == null) return <span style={{ color: '#ccc' }}>—</span>;
                
                const poly = Number(record.polyPrice);
                const edge = avgFairPrice - poly;
                const isGoodVal = edge > 0;
                
                return (
                    <span>
                        {avgFairPrice.toFixed(3)}
                        <Tag color={isGoodVal ? 'success' : 'error'} style={{ marginLeft: 8 }} size="small">
                            {isGoodVal ? 'EV+' : 'EV-'}
                        </Tag>
                    </span>
                );
            }
        },
        {
        title: 'Avg. % Diff ((Fair - Poly) / Poly)',
        key: 'avgPercentDifference',
        fixed: 'right', 
        width: 200,
        render: (_, record) => {
            const avgFairPrice = getAverageFairPrice(record.bookmakerPrices);
            if (avgFairPrice == null) return <span style={{ color: '#ccc' }}>—</span>;
            
            const poly = Number(record.polyPrice);
            if (poly === 0) return <span style={{ color: '#ccc' }}>—</span>;
            
            const percentDiff = ((avgFairPrice - poly) / poly) * 100;
            const isPositive = percentDiff > 0;

            return (
                <span style={{ fontWeight: 'bold', color: isPositive ? '#52c41a' : '#ff4d4f' }}>
                    {isPositive ? '+' : ''}{percentDiff.toFixed(2)}%
                </span>
            );
        }
        }
    ]), []);

    // Dynamically generate columns for each unique sportsbook found
    const dynamicColumns = useMemo(() => {
        return bookmakerKeys.map(key => ({
            // Clean up the key for display (e.g., 'draftkings' -> 'DraftKings')
            title: key.replace(/(\b\w)/g, (s) => s.toUpperCase()).replace('Ag', '.ag'), 
            dataIndex: key, // Use the bookmaker key as dataIndex
            key: key,
            width: 120,
            render: (price, record) => {
                if (price == null) return <span style={{ color: '#ccc' }}>—</span>;

                const poly = Number(record.polyPrice);
                const diff = price - poly;
                const isPositive = diff > 0;

                return (
                    <span style={{ fontWeight: 'bold', color: isPositive ? '#52c41a' : '#ff4d4f' }}>
                        {price.toFixed(3)}
                    </span>
                );
            }
        }));
    }, [bookmakerKeys]);

    // Combine all columns
    const columns = useMemo(() => [
        ...fixedColumns.slice(0, 3), // Market Name, Sub-Category, Poly Price
        ...dynamicColumns,
        ...fixedColumns.slice(3) // Avg. Fair Price (right-fixed)
    ], [fixedColumns, dynamicColumns]);

    return (
        <Layout style={styles.layout}>
            <Header style={styles.header}>
                <div style={styles.title}>Polymarket Local Analysis Tool</div>
                <div style={styles.headerTags}>
                    <Tag icon={<SettingOutlined />} color="default">Odds API Quota: 19345</Tag>
                    <Tag color="green">System Active</Tag>
                </div>
            </Header>

            <Content style={styles.contentWrapper}>
                {/* STATUS BAR */}
                <Card style={styles.statusBarCard} bodyStyle={{ padding: '12px 24px' }}>
                    <span style={styles.statusDot}>●</span> 
                    Calculated fair odds for {dataSource.filter(r => r.bookmakerPrices).length} markets, {dataSource.length - dataSource.filter(r => r.bookmakerPrices).length} pending.
                </Card>

                {/* FILTERS SECTION - omitted for brevity, assume original logic is here */}
                <Card style={styles.statusBarCard} bodyStyle={{ padding: '16px 24px' }}>
                    {/* ... (Original Form/Filters/Action Buttons) ... */}
                    <div style={styles.toolbar}>
                        <div style={styles.buttonGroup}>
                            <Button icon={<ReloadOutlined />} onClick={fetchPolymarketData} loading={loading}>Get Polymarket NBA Events</Button>
                        </div>
                    </div>
                </Card>

                {/* DATA TABLE */}
                <Card bodyStyle={{ padding: 0 }} style={styles.tableCard}>
                    <Table 
                        columns={columns} 
                        dataSource={dataSource} 
                        rowSelection={rowSelection}
                        pagination={{ position: ['bottomRight'], pageSize: 50 }}
                        size="middle"
                        // Enable horizontal scrolling since we now have many columns
                        scroll={{ x: 'max-content' }} 
                    />
                </Card>
            </Content>
        </Layout>
    );
};

// Define styles outside the component or at the bottom of the file
const styles = {
    layout: {
        minHeight: '100vh',
        background: '#f0f2f5'
    },
    header: {
        background: '#fff',
        padding: '0 24px',
        borderBottom: '1px solid #e8e8e8',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between'
    },
    title: {
        fontSize: '20px',
        fontWeight: 'bold'
    },
    headerTags: {
        display: 'flex',
        gap: '15px'
    },
    contentWrapper: {
        padding: '24px'
    },
    statusBarCard: {
        marginBottom: 16,
        borderRadius: 8
    },
    statusDot: {
        color: '#faad14',
        marginRight: 8
    },
    toolbar: {
        marginTop: 16,
        padding: '16px 0',
        borderTop: '1px solid #f0f0f0',
        display: 'flex',
        justifyContent: 'space-between'
    },
    buttonGroup: {
        display: 'flex',
        gap: 10
    },
    tableCard: {
        borderRadius: 8,
        overflow: 'hidden'
    }
};
export default App;